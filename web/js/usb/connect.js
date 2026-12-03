// Choosing a board and opening a connection to it.
//
// On Android, Chrome reaches USB devices through WebUSB, and PocketFlash's own drivers talk to the
// USB-serial chip. On a laptop the operating system already owns serial chips, so PocketFlash uses
// the Web Serial API there instead. Picos in BOOTSEL mode always go through WebUSB.

import { ByteQueue, hex } from '../bytes.js';
import { driverFor, USB_FILTERS, FtdiMpsse } from './drivers.js';
import { Picoboot, RP_VENDOR, BOOT_PRODUCT, chipOf, requestBootsel } from '../flash/picoboot.js';
import { sleep } from '../bytes.js';

export const isAndroid = () => /Android/i.test(navigator.userAgent);
export const hasWebUsb = () => 'usb' in navigator;
export const hasWebSerial = () => 'serial' in navigator;

/** 'usb' or 'serial', from the user's setting or what suits this device. */
export function serialMethod(setting = 'auto') {
  if (setting === 'usb' && hasWebUsb()) return 'usb';
  if (setting === 'serial' && hasWebSerial()) return 'serial';
  if (isAndroid() && hasWebUsb()) return 'usb';
  if (hasWebSerial()) return 'serial';
  if (hasWebUsb()) return 'usb';
  return null;
}

/** Wraps a Web Serial port in the same interface as the WebUSB drivers. */
export class WebSerialPort {
  constructor(port) {
    this.port = port;
    this.queue = new ByteQueue();
    this.chip = 'Web Serial';
  }

  get label() {
    const info = this.port.getInfo();
    return info.usbVendorId ? `USB serial ${hex(info.usbVendorId, 4)}:${hex(info.usbProductId, 4)}` : 'Serial port';
  }

  get usbIds() {
    const info = this.port.getInfo();
    return { vendorId: info.usbVendorId, productId: info.usbProductId };
  }

  async open(baudRate, { parity = 'none' } = {}) {
    this.parity = parity;
    await this.port.open({ baudRate, parity, bufferSize: 8192 });
    this.writer = this.port.writable.getWriter();
    this.reading = true;
    this.readLoop();
    await this.setSignals({ dtr: true, rts: true });
  }

  async readLoop() {
    while (this.reading && this.port.readable) {
      this.reader = this.port.readable.getReader();
      try {
        for (;;) {
          const { value, done } = await this.reader.read();
          if (done) break;
          this.queue.push(value);
        }
      } catch {
        // a framing error or the board going away; try again if still open
      } finally {
        this.reader.releaseLock();
      }
    }
  }

  async setSignals({ dtr, rts }) {
    await this.port.setSignals({ dataTerminalReady: dtr, requestToSend: rts });
  }

  async write(bytes) {
    await this.writer.write(bytes);
  }

  async close() {
    this.reading = false;
    try {
      await this.reader?.cancel();
    } catch {
      // already closed
    }
    try {
      this.writer?.releaseLock();
      await this.port.close();
    } catch {
      // already closed
    }
  }
}

const serialFilters = USB_FILTERS.filter(f => f.vendorId).map(f => ({ usbVendorId: f.vendorId }));

/**
 * Opens a serial connection. With `ask` false it only uses a device this site already has
 * permission for (no prompt, so it works after a long build). Returns null if there's none.
 */
export async function openSerial({ baudRate, method, ask, parity = 'none', avoidVendors = [] }) {
  const wanted = vendorId => !avoidVendors.includes(vendorId);
  if (method === 'serial') {
    let port = (await navigator.serial.getPorts()).find(p => wanted(p.getInfo().usbVendorId));
    if (!port && ask) port = await navigator.serial.requestPort({ filters: serialFilters });
    if (!port) return null;
    const conn = new WebSerialPort(port);
    await conn.open(baudRate, { parity });
    return conn;
  }
  if (method === 'usb') {
    const known = (await navigator.usb.getDevices()).filter(d => !chipOf(d) && wanted(d.vendorId));
    let device = known[0];
    if (!device && ask) device = await navigator.usb.requestDevice({ filters: USB_FILTERS });
    if (!device) return null;
    const conn = await driverFor(device);
    if (!conn) throw new Error(`PocketFlash doesn't have a driver for this USB device (${hex(device.vendorId, 4)}:${hex(device.productId, 4)}).`);
    await conn.open(baudRate, { parity });
    return conn;
  }
  throw new Error('This browser can\'t reach USB devices. Use Chrome on Android, or Chrome or Edge on a computer.');
}

/** Opens an FPGA board's FTDI chip in MPSSE mode, always through WebUSB. Same `ask` rule as openSerial. */
export async function openMpsse({ ask }) {
  if (!hasWebUsb()) throw new Error("This browser doesn't support WebUSB. Use Chrome on Android, or Chrome or Edge on a computer.");
  const known = (await navigator.usb.getDevices()).filter(d => FtdiMpsse.matches(d));
  let device = known[0];
  if (!device && ask) {
    device = await navigator.usb.requestDevice({
      filters: [
        { vendorId: 0x0403, productId: 0x6010 }, // FT2232H, on the iCEBreaker
        { vendorId: 0x0403, productId: 0x6014 }, // FT232H, on the UPduino
        { vendorId: 0x0403, productId: 0x6011 }, // FT4232H
      ],
    });
  }
  if (!device) return null;
  const conn = new FtdiMpsse(device);
  await conn.open();
  return conn;
}

/** Opens a Pico in BOOTSEL mode. Same `ask` rule as openSerial. */
export async function openPicoboot({ ask }) {
  if (!hasWebUsb()) throw new Error("This browser doesn't support WebUSB. Use Chrome on Android, or Chrome or Edge on a computer.");
  const boot = (await navigator.usb.getDevices()).filter(d => chipOf(d));
  let device = boot[0];
  if (!device && ask) {
    device = await navigator.usb.requestDevice({
      filters: [
        { vendorId: RP_VENDOR, productId: BOOT_PRODUCT.RP2040 },
        { vendorId: RP_VENDOR, productId: BOOT_PRODUCT.RP2350 },
      ],
    });
  }
  if (!device) return null;
  const pb = new Picoboot(device);
  await pb.open();
  return pb;
}

/**
 * If a Pico this site already knows is running a program with USB serial, reboots it into BOOTSEL
 * and waits for it to come back. Returns the opened Picoboot, or null if that wasn't possible.
 */
export async function rebootPicoIntoBootsel({ log = () => {}, timeoutMs = 6000 } = {}) {
  if (!hasWebUsb()) return null;
  const running = (await navigator.usb.getDevices()).filter(d => d.vendorId === RP_VENDOR && !chipOf(d));
  let asked = false;
  for (const device of running) {
    if (await requestBootsel(device)) {
      asked = true;
      log('Asked the running Pico to restart in BOOTSEL mode');
      break;
    }
  }
  if (!asked) return null;
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    await sleep(300);
    const pb = await openPicoboot({ ask: false }).catch(() => null);
    if (pb) return pb;
  }
  return null;
}

/** True when the browser was asked to pick a device and the user closed the picker. */
export const cancelled = e => e && (e.name === 'NotFoundError' || /No device selected|No port selected/i.test(e.message));
