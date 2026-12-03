// USB-serial drivers written against WebUSB, for Chrome on Android where the browser talks to the
// USB chip itself. Each driver turns its chip's control requests into the same small interface:
//
//   open(baudRate, { parity })  setSignals({ dtr, rts })  write(bytes)  close()
//
// `parity` is 'none' (the default), 'even' or 'odd'; the MSP430's bootloader needs even.
//   queue: a ByteQueue that fills with everything the board sends
//
// The request sequences follow the Linux kernel drivers (cdc-acm, ch341, cp210x, ftdi_sio).

import { ByteQueue, sleep } from '../bytes.js';

const PARITY = { none: 0, odd: 1, even: 2 };
function parityCode(parity = 'none') {
  if (!(parity in PARITY)) throw new Error(`Unknown parity "${parity}".`);
  return PARITY[parity];
}

class UsbSerial {
  constructor(device) {
    this.device = device;
    this.queue = new ByteQueue();
    this.reading = false;
    this.dtr = false;
    this.rts = false;
  }

  get label() {
    return `${this.device.productName || 'USB device'} (${this.chip})`;
  }

  /** The USB vendor and product IDs, so flashers can tell which kind of port this is. */
  get usbIds() {
    return { vendorId: this.device.vendorId, productId: this.device.productId };
  }

  async claim(interfaceNumber) {
    const d = this.device;
    if (!d.opened) await d.open();
    if (!d.configuration) await d.selectConfiguration(1);
    await d.claimInterface(interfaceNumber);
  }

  /** Finds the bulk endpoints on an interface. */
  endpoints(interfaceNumber) {
    const iface = this.device.configuration.interfaces.find(i => i.interfaceNumber === interfaceNumber);
    const alt = iface.alternate || iface.alternates[0];
    const inEp = alt.endpoints.find(e => e.type === 'bulk' && e.direction === 'in');
    const outEp = alt.endpoints.find(e => e.type === 'bulk' && e.direction === 'out');
    if (!inEp || !outEp) throw new Error('This USB interface has no bulk endpoints.');
    this.epIn = inEp.endpointNumber;
    this.epOut = outEp.endpointNumber;
    this.packetSize = inEp.packetSize || 64;
  }

  control(requestType, recipient, request, value, index, data) {
    const setup = { requestType, recipient, request, value, index };
    return data === undefined
      ? this.device.controlTransferOut(setup)
      : this.device.controlTransferOut(setup, data);
  }

  startReading() {
    this.reading = true;
    const loop = async () => {
      while (this.reading) {
        try {
          const result = await this.device.transferIn(this.epIn, Math.max(this.packetSize, 64) * 4);
          if (result.status === 'stall') {
            await this.device.clearHalt('in', this.epIn);
            continue;
          }
          if (result.data && result.data.byteLength) {
            this.queue.push(this.unwrap(new Uint8Array(result.data.buffer, result.data.byteOffset, result.data.byteLength)));
          }
        } catch (e) {
          if (this.reading) this.queue.fail(new Error('The board was disconnected.'));
          this.reading = false;
        }
      }
    };
    loop();
  }

  /** Some chips add status bytes to the data; drivers override this to remove them. */
  unwrap(bytes) {
    return bytes;
  }

  async write(bytes) {
    const result = await this.device.transferOut(this.epOut, bytes);
    if (result.status !== 'ok') throw new Error(`Sending to the board failed (${result.status}).`);
  }

  async close() {
    this.reading = false;
    try {
      await this.device.close();
    } catch {
      // already gone
    }
  }
}

/** USB CDC-ACM: the standard serial class. Arduino Uno R3 and Mega (ATmega16U2), a running Pico, ESP32-S3 and others. */
export class CdcAcm extends UsbSerial {
  chip = 'CDC-ACM';

  static matches(device) {
    return Boolean(CdcAcm.interfaces(device));
  }

  static interfaces(device) {
    const ifaces = device.configuration?.interfaces || [];
    const control = ifaces.find(i => i.alternates[0].interfaceClass === 0x02 && i.alternates[0].interfaceSubclass === 0x02);
    const data = ifaces.find(i => i.alternates[0].interfaceClass === 0x0a);
    return control && data ? { control: control.interfaceNumber, data: data.interfaceNumber } : null;
  }

  async open(baudRate, { parity = 'none' } = {}) {
    this.parity = parity;
    parityCode(parity);
    const d = this.device;
    if (!d.opened) await d.open();
    if (!d.configuration) await d.selectConfiguration(1);
    const found = CdcAcm.interfaces(d);
    if (!found) throw new Error('This device has no CDC serial interface.');
    this.controlInterface = found.control;
    await d.claimInterface(found.control);
    await d.claimInterface(found.data);
    this.endpoints(found.data);
    await this.setBaudRate(baudRate);
    await this.setSignals({ dtr: true, rts: true });
    this.startReading();
  }

  async setBaudRate(baudRate) {
    // SET_LINE_CODING: baud (32-bit), 1 stop bit, parity, 8 data bits
    const coding = new Uint8Array(7);
    new DataView(coding.buffer).setUint32(0, baudRate, true);
    coding[5] = parityCode(this.parity);
    coding[6] = 8;
    await this.control('class', 'interface', 0x20, 0, this.controlInterface, coding);
  }

  async setSignals({ dtr = this.dtr, rts = this.rts }) {
    this.dtr = dtr;
    this.rts = rts;
    await this.control('class', 'interface', 0x22, (dtr ? 1 : 0) | (rts ? 2 : 0), this.controlInterface);
  }
}

/** WCH CH340 and CH341, on most Arduino Nano and Uno clones. */
export class Ch34x extends UsbSerial {
  chip = 'CH340';

  static matches(device) {
    return device.vendorId === 0x1a86 && [0x7523, 0x5523, 0x7522].includes(device.productId);
  }

  /** The CH34x baud rate registers, from the Linux and usb-serial-for-android drivers. */
  static baudRegisters(baudRate) {
    let factor;
    let divisor;
    if (baudRate === 921600) {
      divisor = 7;
      factor = 0xf300;
    } else {
      const BASE = 1532620800;
      factor = Math.floor(BASE / baudRate);
      divisor = 3;
      while (factor > 0xfff0 && divisor > 0) {
        factor >>= 3;
        divisor--;
      }
      if (factor > 0xfff0) throw new Error(`The CH340 can't run at ${baudRate} baud.`);
      factor = 0x10000 - factor;
    }
    divisor |= 0x80; // send each byte right away instead of waiting for a full buffer
    return { reg1312: (factor & 0xff00) | divisor, reg0f2c: factor & 0xff };
  }

  /** The line control register: RX and TX on, 8 data bits, 1 stop bit, and the parity bits from the Linux driver. */
  static lineControl(parity = 'none') {
    return 0xc3 | { none: 0, odd: 0x08, even: 0x18 }[parity];
  }

  async open(baudRate, { parity = 'none' } = {}) {
    parityCode(parity);
    this.parity = parity;
    await this.claim(0);
    this.endpoints(0);
    const out = (request, value, index) => this.control('vendor', 'device', request, value, index);
    await out(0xa1, 0, 0); // serial init
    await this.setBaudRate(baudRate);
    await out(0x9a, 0x2518, Ch34x.lineControl(parity));
    await out(0xa1, 0x501f, 0xd90a);
    await this.setBaudRate(baudRate);
    await this.setSignals({ dtr: true, rts: true });
    this.startReading();
  }

  async setBaudRate(baudRate) {
    const { reg1312, reg0f2c } = Ch34x.baudRegisters(baudRate);
    await this.control('vendor', 'device', 0x9a, 0x1312, reg1312);
    await this.control('vendor', 'device', 0x9a, 0x0f2c, reg0f2c);
  }

  async setSignals({ dtr = this.dtr, rts = this.rts }) {
    this.dtr = dtr;
    this.rts = rts;
    // The modem control bits are active low.
    const bits = (dtr ? 0x20 : 0) | (rts ? 0x40 : 0);
    await this.control('vendor', 'device', 0xa4, ~bits & 0xffff, 0);
  }
}

/** Silicon Labs CP2102 and friends, on many ESP32 boards. */
export class Cp210x extends UsbSerial {
  chip = 'CP210x';

  static matches(device) {
    return device.vendorId === 0x10c4 && [0xea60, 0xea70, 0xea71].includes(device.productId);
  }

  async open(baudRate, { parity = 'none' } = {}) {
    this.parity = parity;
    await this.claim(0);
    this.endpoints(0);
    this.interfaceNumber = 0;
    await this.request(0x00, 0x0001); // IFC_ENABLE
    await this.request(0x03, 0x0800 | (parityCode(parity) << 4)); // SET_LINE_CTL: 8 data bits, parity, 1 stop bit
    await this.setBaudRate(baudRate);
    await this.setSignals({ dtr: true, rts: true });
    this.startReading();
  }

  request(request, value, data) {
    return this.control('vendor', 'interface', request, value, this.interfaceNumber, data);
  }

  async setBaudRate(baudRate) {
    const data = new Uint8Array(4);
    new DataView(data.buffer).setUint32(0, baudRate, true);
    await this.request(0x1e, 0, data); // SET_BAUDRATE
  }

  async setSignals({ dtr = this.dtr, rts = this.rts }) {
    this.dtr = dtr;
    this.rts = rts;
    // SET_MHS: the high byte says which lines to change, the low byte their new state.
    await this.request(0x07, 0x0300 | (dtr ? 1 : 0) | (rts ? 2 : 0));
  }

  async close() {
    try {
      await this.request(0x00, 0x0000);
    } catch {
      // unplugged
    }
    await super.close();
  }
}

/** FTDI FT232R, FT232H, FT2232 and others. On older Arduino Nanos, Duemilanoves and many FPGA boards. */
export class Ftdi extends UsbSerial {
  chip = 'FTDI';

  static matches(device) {
    return device.vendorId === 0x0403;
  }

  /** The chip type comes from the device's version number (bcdDevice). */
  static chipType(device) {
    const major = device.deviceVersionMajor;
    return { 4: 'FT232B', 5: 'FT2232C', 6: 'FT232R', 7: 'FT2232H', 8: 'FT4232H', 9: 'FT232H', 0x10: 'FT230X' }[major] || 'FT232R';
  }

  static isHighSpeed(type) {
    return type === 'FT2232H' || type === 'FT4232H' || type === 'FT232H';
  }

  /**
   * The baud rate divisor, encoded the way the chip expects. Returns { value, index }.
   * Classic chips divide a 3 MHz clock in eighths; high-speed chips can use a 12 MHz clock.
   */
  static baudDivisor(baudRate, type, port = 0) {
    const fractions = [0, 3, 2, 4, 1, 5, 6, 7];
    let encoded;
    if (Ftdi.isHighSpeed(type) && baudRate >= 1200) {
      const eighths = Math.round((8 * 120000000) / (10 * baudRate));
      encoded = (eighths >> 3) | (fractions[eighths & 7] << 14) | 0x20000; // bit 17: use the 12 MHz clock
      if (encoded === 0x20001) encoded = 0x20000;
      else if (encoded === 0x24001) encoded = 0x20001;
    } else {
      const eighths = Math.round(48000000 / (2 * baudRate));
      encoded = (eighths >> 3) | (fractions[eighths & 7] << 14);
      if (encoded === 1) encoded = 0; // 3 Mbaud
      else if (encoded === 0x4001) encoded = 1; // 2 Mbaud
    }
    const value = encoded & 0xffff;
    let index = encoded >> 16;
    if (Ftdi.isHighSpeed(type) || type === 'FT2232C' || type === 'FT4232H') index = (index << 8) | port;
    return { value, index };
  }

  async open(baudRate, { parity = 'none' } = {}) {
    this.parity = parity;
    const d = this.device;
    if (!d.opened) await d.open();
    if (!d.configuration) await d.selectConfiguration(1);
    this.interfaceNumber = d.configuration.interfaces[0].interfaceNumber;
    await d.claimInterface(this.interfaceNumber);
    this.endpoints(this.interfaceNumber);
    this.type = Ftdi.chipType(d);
    this.chip = this.type;
    this.port = this.interfaceNumber + 1; // multi-port chips number their ports from 1
    const out = (request, value) => this.control('vendor', 'device', request, value, this.port);
    await out(0x00, 0x0000); // reset
    await this.setBaudRate(baudRate);
    await out(0x04, 0x0008 | (parityCode(parity) << 8)); // 8 data bits, parity, 1 stop bit
    await out(0x02, 0x0000); // no flow control
    await out(0x09, 2); // latency timer 2 ms, so bootloader replies come back quickly
    await this.setSignals({ dtr: true, rts: true });
    this.startReading();
  }

  async setBaudRate(baudRate) {
    const { value, index } = Ftdi.baudDivisor(baudRate, this.type, this.port);
    await this.control('vendor', 'device', 0x03, value, index);
  }

  async setSignals({ dtr = this.dtr, rts = this.rts }) {
    this.dtr = dtr;
    this.rts = rts;
    const out = value => this.control('vendor', 'device', 0x01, value, this.port);
    await out(0x0100 | (dtr ? 1 : 0));
    await out(0x0200 | (rts ? 2 : 0));
  }

  /** FTDI chips start every USB packet with two modem status bytes. */
  unwrap(bytes) {
    return Ftdi.stripStatus(bytes, this.packetSize);
  }

  static stripStatus(bytes, packetSize) {
    const out = [];
    for (let o = 0; o < bytes.length; o += packetSize) out.push(...bytes.subarray(o + 2, o + packetSize));
    return Uint8Array.from(out);
  }
}

/**
 * An FTDI port switched to MPSSE, its SPI/JTAG engine, for flashing FPGA boards. Uses port A, as iceprog does.
 * Only chips with MPSSE work: FT2232H (iCEBreaker), FT232H (UPduino), FT4232H and FT2232C/D.
 */
export class FtdiMpsse extends Ftdi {
  static matches(device) {
    return device.vendorId === 0x0403 && [0x6010, 0x6011, 0x6014].includes(device.productId);
  }

  async open() {
    const d = this.device;
    if (!d.opened) await d.open();
    if (!d.configuration) await d.selectConfiguration(1);
    this.interfaceNumber = d.configuration.interfaces[0].interfaceNumber;
    try {
      await d.claimInterface(this.interfaceNumber);
    } catch {
      throw new Error(
        "Couldn't take over the board's USB chip; the computer's own FTDI driver has it. On a phone this doesn't happen. " +
          'On a computer, see "Flashing FPGA boards from a computer" in the README.',
      );
    }
    this.endpoints(this.interfaceNumber);
    this.type = Ftdi.chipType(d);
    this.chip = `${this.type} MPSSE`;
    this.highSpeed = Ftdi.isHighSpeed(this.type);
    this.port = this.interfaceNumber + 1;
    const out = (request, value) => this.control('vendor', 'device', request, value, this.port);
    await out(0x00, 0x0000); // reset
    await out(0x00, 0x0001); // clear what the chip has received
    await out(0x00, 0x0002); // clear what it was about to send
    await out(0x09, 1); // latency timer 1 ms
    await out(0x0b, 0x0000); // bit mode: reset
    await out(0x0b, 0x02ff); // bit mode: MPSSE, all pins under its control
    this.startReading();
  }

  async close() {
    try {
      await this.control('vendor', 'device', 0x0b, 0x0000, this.port); // back to a normal serial port
    } catch {
      // the board may already be gone
    }
    await super.close();
  }
}

export const DRIVERS = [Ch34x, Cp210x, Ftdi, CdcAcm];

/** Picks the driver for a WebUSB device, or null if none fits. */
export async function driverFor(device) {
  if (!device.opened) await device.open();
  if (!device.configuration) await device.selectConfiguration(1);
  const Driver = DRIVERS.find(D => D.matches(device));
  return Driver ? new Driver(device) : null;
}

/** Vendors PocketFlash asks the browser to show when connecting over USB. */
export const USB_FILTERS = [
  { vendorId: 0x2341 }, // Arduino
  { vendorId: 0x2a03 }, // Arduino.org
  { vendorId: 0x1a86 }, // WCH (CH340)
  { vendorId: 0x10c4 }, // Silicon Labs (CP210x)
  { vendorId: 0x0403 }, // FTDI
  { vendorId: 0x2e8a }, // Raspberry Pi
  { vendorId: 0x303a }, // Espressif
  { classCode: 0x02 }, // any CDC serial device
];

export { sleep };
