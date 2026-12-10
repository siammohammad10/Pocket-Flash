// Flashing Raspberry Pi Pico boards through PICOBOOT, the USB interface built into the chip's boot ROM.
// Hold BOOTSEL while plugging the board in and it shows up as a USB device with this interface
// (next to the drag-and-drop drive). Commands are 32-byte packets on a pair of bulk endpoints.

import { parseUf2, toPages, sectorRanges, FAMILY, Uf2Error } from './uf2.js';

export const RP_VENDOR = 0x2e8a;
export const BOOT_PRODUCT = { RP2040: 0x0003, RP2350: 0x000f };

const MAGIC = 0x431fd10b;
const CMD = {
  EXCLUSIVE_ACCESS: 0x01,
  REBOOT: 0x02, // RP2040
  FLASH_ERASE: 0x03,
  READ: 0x84, // the top bit means data comes back to the host
  WRITE: 0x05,
  EXIT_XIP: 0x06,
  ENTER_CMD_XIP: 0x07,
  REBOOT2: 0x0a, // RP2350
};
const INTERFACE_RESET = 0x41;

const FLASH_START = 0x10000000;
const PAGE = 256;
const SECTOR = 4096;
const WRITE_CHUNK = 4096; // pages are sent in groups of up to one sector

export class PicobootError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PicobootError';
  }
}

/**
 * A running Pico built with the SDK's USB serial (stdio_usb) has a small "reset" interface:
 * vendor class 0xFF, subclass 0, protocol 1. A control request on it reboots the board into BOOTSEL.
 * The request has to be a class request, as picotool sends it: TinyUSB hands every vendor request to one
 * app-wide callback, which in the SDK only knows the Microsoft OS descriptor, so a vendor request stalls.
 */
const RESET_REQUEST_BOOTSEL = 0x01;

export function resetInterfaceOf(device) {
  const iface = device.configuration?.interfaces.find(i => {
    const a = i.alternates[0];
    return a.interfaceClass === 0xff && a.interfaceSubclass === 0x00 && a.interfaceProtocol === 0x01;
  });
  return iface ? iface.interfaceNumber : null;
}

/** Asks a running Pico to reboot into BOOTSEL. Returns false if it has no reset interface or refuses. */
export async function requestBootsel(device) {
  if (device.vendorId !== RP_VENDOR || chipOf(device)) return false;
  if (!device.opened) await device.open();
  if (!device.configuration) await device.selectConfiguration(1);
  const number = resetInterfaceOf(device);
  if (number === null) return false;
  try {
    await device.claimInterface(number);
  } catch {
    // it may already be claimed by this page; the request can still go through
  }
  let refused = false;
  try {
    // wValue 0: no activity LED, and keep both the drive and PICOBOOT enabled
    const result = await device.controlTransferOut({ requestType: 'class', recipient: 'interface', request: RESET_REQUEST_BOOTSEL, value: 0, index: number });
    refused = result?.status === 'stall';
  } catch {
    // the board often disconnects before it answers
  }
  try {
    await device.close();
  } catch {
    // already gone
  }
  return !refused;
}

export function chipOf(device) {
  if (device.vendorId !== RP_VENDOR) return null;
  if (device.productId === BOOT_PRODUCT.RP2040) return 'RP2040';
  if (device.productId === BOOT_PRODUCT.RP2350) return 'RP2350';
  return null;
}

export class Picoboot {
  /** @param device a WebUSB USBDevice for a board in BOOTSEL mode */
  constructor(device) {
    this.device = device;
    this.chip = chipOf(device);
    this.token = 1;
  }

  async open() {
    if (!this.chip) throw new PicobootError("This isn't a Pico in BOOTSEL mode. Hold BOOTSEL while you plug it in.");
    const d = this.device;
    if (!d.opened) await d.open();
    if (!d.configuration) await d.selectConfiguration(1);

    for (const iface of d.configuration.interfaces) {
      const alt = iface.alternates[0];
      if (alt.interfaceClass !== 0xff) continue;
      const bulkIn = alt.endpoints.find(e => e.type === 'bulk' && e.direction === 'in');
      const bulkOut = alt.endpoints.find(e => e.type === 'bulk' && e.direction === 'out');
      if (bulkIn && bulkOut) {
        this.interfaceNumber = iface.interfaceNumber;
        this.epIn = bulkIn.endpointNumber;
        this.epOut = bulkOut.endpointNumber;
        break;
      }
    }
    if (this.interfaceNumber === undefined) throw new PicobootError('No PICOBOOT interface found on this device.');
    await d.claimInterface(this.interfaceNumber);
    await d.controlTransferOut({
      requestType: 'vendor',
      recipient: 'interface',
      request: INTERFACE_RESET,
      value: 0,
      index: this.interfaceNumber,
    });
  }

  async close() {
    try {
      await this.device.releaseInterface(this.interfaceNumber);
    } catch {
      // the board may already have rebooted
    }
    try {
      await this.device.close();
    } catch {
      // same
    }
  }

  async command(id, args = new Uint8Array(0), transferLength = 0, data = null) {
    const packet = new Uint8Array(32);
    const view = new DataView(packet.buffer);
    view.setUint32(0, MAGIC, true);
    view.setUint32(4, this.token++, true);
    view.setUint8(8, id);
    view.setUint8(9, args.length);
    view.setUint32(12, transferLength, true);
    packet.set(args, 16);

    const out = await this.device.transferOut(this.epOut, packet);
    if (out.status !== 'ok') throw new PicobootError(`Command 0x${id.toString(16)} was not accepted (${out.status}).`);

    if (id & 0x80) {
      const reply = await this.device.transferIn(this.epIn, transferLength);
      if (reply.status !== 'ok') throw new PicobootError(`Reading from the board failed (${reply.status}).`);
      await this.device.transferOut(this.epOut, new Uint8Array(0)); // acknowledge
      return new Uint8Array(reply.data.buffer, reply.data.byteOffset, reply.data.byteLength);
    }
    if (transferLength) {
      const sent = await this.device.transferOut(this.epOut, data);
      if (sent.status !== 'ok') throw new PicobootError(`Sending data to the board failed (${sent.status}).`);
    }
    const ack = await this.device.transferIn(this.epIn, 64); // the board acknowledges with an empty packet
    if (ack.status !== 'ok') throw new PicobootError(`Command 0x${id.toString(16)} failed on the board (${ack.status}).`);
    return null;
  }

  static args(...words) {
    const a = new Uint8Array(words.length * 4);
    const v = new DataView(a.buffer);
    words.forEach((w, i) => v.setUint32(i * 4, w >>> 0, true));
    return a;
  }

  exclusiveAccess(on = true) {
    return this.command(CMD.EXCLUSIVE_ACCESS, Uint8Array.of(on ? 1 : 0));
  }
  exitXip() {
    return this.command(CMD.EXIT_XIP);
  }
  erase(address, size) {
    return this.command(CMD.FLASH_ERASE, Picoboot.args(address, size));
  }
  write(address, data) {
    return this.command(CMD.WRITE, Picoboot.args(address, data.length), data.length, data);
  }
  read(address, size) {
    return this.command(CMD.READ, Picoboot.args(address, size), size);
  }
  reboot(delayMs = 500) {
    if (this.chip === 'RP2350') return this.command(CMD.REBOOT2, Picoboot.args(0, delayMs, 0, 0)); // flags 0: normal boot
    return this.command(CMD.REBOOT, Picoboot.args(0, 0, delayMs)); // pc 0 and sp 0: boot from flash
  }
}

/** Groups consecutive pages into chunks of up to `max` bytes. */
function chunks(pages, max) {
  const out = [];
  for (const [address, page] of pages) {
    const last = out[out.length - 1];
    if (last && last.address + last.length === address && last.length + page.length <= max) {
      last.parts.push(page);
      last.length += page.length;
    } else {
      out.push({ address, length: page.length, parts: [page] });
    }
  }
  return out.map(c => {
    const data = new Uint8Array(c.length);
    let o = 0;
    for (const p of c.parts) {
      data.set(p, o);
      o += p.length;
    }
    return { address: c.address, data };
  });
}

/**
 * Writes a UF2 file to a Pico in BOOTSEL mode, checks it, and reboots into the new program.
 * @param picoboot an opened Picoboot
 */
export async function flashUf2(picoboot, uf2Bytes, { onProgress = () => {}, log = () => {}, verify = true } = {}) {
  const { blocks, families } = parseUf2(uf2Bytes);
  const family = picoboot.chip === 'RP2350' ? pickRp2350Family(families) : FAMILY.RP2040;
  if (picoboot.chip === 'RP2040' && families.length && !families.includes(FAMILY.RP2040)) {
    throw new Uf2Error('This UF2 is not for the RP2040. Build it for the Pico, not the Pico 2.');
  }
  if (picoboot.chip === 'RP2350' && families.length && family === null) {
    throw new Uf2Error('This UF2 is not for the RP2350. Build it for the Pico 2, not the Pico.');
  }

  const pages = toPages(blocks, { family, pageSize: PAGE, flashStart: FLASH_START });
  if (pages.size === 0) throw new Uf2Error('This UF2 has nothing to write to flash.');
  const erase = sectorRanges([...pages.keys()], SECTOR);
  const writes = chunks(pages, WRITE_CHUNK);
  const bytes = pages.size * PAGE;
  log(`${picoboot.chip}: writing ${bytes} bytes`);

  const steps = erase.length + writes.length * (verify ? 2 : 1);
  let done = 0;
  const step = label => onProgress(++done / steps, label);

  await picoboot.exclusiveAccess(true);
  await picoboot.exitXip();
  for (const r of erase) {
    await picoboot.erase(r.address, r.size);
    step('Erasing');
  }
  for (const w of writes) {
    await picoboot.write(w.address, w.data);
    step('Writing');
  }
  if (verify) {
    log('Reading it back to check');
    for (const w of writes) {
      const read = await picoboot.read(w.address, w.data.length);
      for (let i = 0; i < w.data.length; i++) {
        if (read[i] !== w.data[i]) {
          throw new PicobootError(`Check failed at 0x${(w.address + i).toString(16)}.`);
        }
      }
      step('Checking');
    }
  }
  log('Rebooting into your program');
  await picoboot.reboot(500);
}

function pickRp2350Family(families) {
  // The SDK may add a block with the "absolute" family to work around a boot ROM erratum
  // when copying by drag and drop. It isn't needed when writing through PICOBOOT.
  for (const f of [FAMILY.RP2350_ARM_S, FAMILY.RP2350_RISCV, FAMILY.RP2350_ARM_NS]) if (families.includes(f)) return f;
  return families.length ? null : undefined;
}
