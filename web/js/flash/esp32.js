// Flashing ESP32 boards through the bootloader in the chip's ROM, the protocol esptool.py speaks.
// Packets are SLIP-framed:
//
//   request:  0x00  command  size(2)  checksum(4)  data
//   reply:    0x01  command  size(2)  value(4)     data, ending in status bytes
//
// PocketFlash talks to the ROM directly (esptool's --no-stub mode) and sends the image compressed.
// It supports the original ESP32, the ESP32-S3 and the ESP32-C3, through a USB-serial chip or, on the S3 and C3,
// through the chip's own USB port (the USB-Serial/JTAG controller).

import { sleep, hex, TimeoutError } from '../bytes.js';
import { FlashError } from './stk500v1.js';
import { md5 } from './md5.js';

export const OP = {
  FLASH_BEGIN: 0x02,
  SYNC: 0x08,
  WRITE_REG: 0x09,
  READ_REG: 0x0a,
  SPI_SET_PARAMS: 0x0b,
  SPI_ATTACH: 0x0d,
  CHANGE_BAUDRATE: 0x0f,
  FLASH_DEFL_BEGIN: 0x10,
  FLASH_DEFL_DATA: 0x11,
  FLASH_DEFL_END: 0x12,
  SPI_FLASH_MD5: 0x13,
};

const CHIP_MAGIC_REG = 0x40001000;
export const CHIPS = {
  0x00f01d83: 'ESP32',
  0x000007c6: 'ESP32-S2',
  0x00000009: 'ESP32-S3',
  0x6921506f: 'ESP32-C3',
  0x1b31506f: 'ESP32-C3',
  0x4881606f: 'ESP32-C3',
  0x4361606f: 'ESP32-C3',
  0x2ce0806f: 'ESP32-C6',
};

/**
 * What differs between chips. Newer ROMs take a fifth word in FLASH_DEFL_BEGIN (1 to encrypt, 0 not to).
 * `rtc` is the RTC controller's watchdog registers, which need turning off when flashing through the
 * USB-Serial/JTAG port, because nothing feeds them there (esptool does the same).
 */
export const CHIP_INFO = {
  ESP32: { encryptFlag: false, bootloaderAt: 0x1000 },
  'ESP32-S3': {
    encryptFlag: true,
    bootloaderAt: 0x0,
    rtc: { wdtConfig0: 0x60008098, wdtProtect: 0x600080b0, swdConf: 0x600080b4, swdProtect: 0x600080b8 },
  },
  'ESP32-C3': {
    encryptFlag: true,
    bootloaderAt: 0x0,
    rtc: { wdtConfig0: 0x60008090, wdtProtect: 0x600080a8, swdConf: 0x600080ac, swdProtect: 0x600080b0 },
  },
};
const WDT_KEY = 0x50d83aa1;
const SWD_KEY = 0x8f1d312a;
const SWD_AUTO_FEED = 1 << 31;

/** Espressif's USB-Serial/JTAG controller, the built-in USB port on the ESP32-S3, C3 and later. */
export const USB_JTAG_SERIAL = { vendorId: 0x303a, productId: 0x1001 };
export function isUsbJtagSerial(conn) {
  const ids = conn.usbIds;
  return Boolean(ids && ids.vendorId === USB_JTAG_SERIAL.vendorId && ids.productId === USB_JTAG_SERIAL.productId);
}

const ROM_STATUS_BYTES = 4;
const BLOCK = 0x400; // the ROM loader takes 1 KB blocks
const ERASE_TIMEOUT_PER_MB = 30000;

/* ---------- SLIP framing ---------- */

export function slipEncode(bytes) {
  const out = [0xc0];
  for (const b of bytes) {
    if (b === 0xc0) out.push(0xdb, 0xdc);
    else if (b === 0xdb) out.push(0xdb, 0xdd);
    else out.push(b);
  }
  out.push(0xc0);
  return Uint8Array.from(out);
}

/** Reads one SLIP packet from the connection's queue. */
export async function readSlip(queue, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  const left = () => Math.max(1, deadline - Date.now());
  // find the start of a packet
  while ((await queue.read(1, left()))[0] !== 0xc0);
  const out = [];
  for (;;) {
    const b = (await queue.read(1, left()))[0];
    if (b === 0xc0) {
      if (out.length === 0) continue; // two delimiters in a row: still waiting for the packet
      return Uint8Array.from(out);
    }
    if (b === 0xdb) {
      const e = (await queue.read(1, left()))[0];
      out.push(e === 0xdc ? 0xc0 : e === 0xdd ? 0xdb : e);
    } else out.push(b);
  }
}

export function checksum(data, seed = 0xef) {
  let c = seed;
  for (const b of data) c ^= b;
  return c;
}

const u32 = (...words) => {
  const a = new Uint8Array(words.length * 4);
  const v = new DataView(a.buffer);
  words.forEach((w, i) => v.setUint32(i * 4, w >>> 0, true));
  return a;
};

/** zlib-compresses bytes with the browser's built-in CompressionStream. */
export async function deflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/* ---------- Reset sequences ----------
   On ESP32 dev boards with a USB-serial chip, two transistors connect DTR and RTS to IO0 and EN:
   EN (reset) goes low when RTS is on and DTR is off; IO0 goes low when DTR is on and RTS is off.
   Releasing EN while IO0 is low starts the ROM bootloader. Boards with a big capacitor on EN come out of
   reset slowly, so a second try holds IO0 low for longer, as esptool does.

   The USB-Serial/JTAG port has no transistors; the controller reads DTR and RTS itself and wants the
   sequence esptool uses for it, which passes through both lines on rather than both off. */

export async function classicReset(conn, holdMs = 50) {
  await conn.setSignals({ dtr: false, rts: true }); // hold the chip in reset
  await sleep(100);
  await conn.setSignals({ dtr: true, rts: false }); // let it run with IO0 low: bootloader
  await sleep(holdMs);
  await conn.setSignals({ dtr: false, rts: false }); // release IO0
  await sleep(50);
  conn.queue.clear();
}

export async function usbJtagReset(conn) {
  await conn.setSignals({ dtr: false, rts: false });
  await sleep(100);
  await conn.setSignals({ dtr: true, rts: false }); // boot pin low
  await sleep(100);
  await conn.setSignals({ dtr: true, rts: true });
  await conn.setSignals({ dtr: false, rts: true }); // reset
  await sleep(100);
  await conn.setSignals({ dtr: false, rts: false }); // out of reset, into the bootloader
  await sleep(50);
  conn.queue.clear();
}

/** The reset sequences to try, in order, for this connection. */
export function resetSequences(conn) {
  if (isUsbJtagSerial(conn)) return [c => usbJtagReset(c), c => usbJtagReset(c)];
  return [c => classicReset(c, 50), c => classicReset(c, 550)];
}

export async function hardReset(conn) {
  const usb = isUsbJtagSerial(conn);
  await conn.setSignals({ dtr: false, rts: true });
  await sleep(usb ? 200 : 100);
  await conn.setSignals({ dtr: false, rts: false });
  if (usb) await sleep(200);
}

/* ---------- The ROM loader ---------- */

export class EspRom {
  constructor(conn) {
    this.conn = conn;
  }

  async command(op, data = new Uint8Array(0), chk = 0, timeoutMs = 3000) {
    const packet = new Uint8Array(8 + data.length);
    const v = new DataView(packet.buffer);
    v.setUint8(0, 0x00);
    v.setUint8(1, op);
    v.setUint16(2, data.length, true);
    v.setUint32(4, chk, true);
    packet.set(data, 8);
    await this.conn.write(slipEncode(packet));

    const deadline = Date.now() + timeoutMs;
    // replies to earlier commands (the ROM answers SYNC several times) are skipped
    for (;;) {
      const reply = await readSlip(this.conn.queue, Math.max(1, deadline - Date.now()));
      if (reply.length < 8 || reply[0] !== 0x01 || reply[1] !== op) continue;
      const rv = new DataView(reply.buffer, reply.byteOffset, reply.byteLength);
      const size = rv.getUint16(2, true);
      const value = rv.getUint32(4, true);
      const body = reply.subarray(8, 8 + size);
      const status = body.subarray(body.length - ROM_STATUS_BYTES);
      if (status[0] !== 0) throw new FlashError(`The ESP32 refused command ${hex(op)} (error ${hex(status[1])}).`);
      return { value, data: body.subarray(0, body.length - ROM_STATUS_BYTES) };
    }
  }

  async sync(attempts = 5) {
    const data = Uint8Array.from([0x07, 0x07, 0x12, 0x20, ...new Array(32).fill(0x55)]);
    for (let i = 0; i < attempts; i++) {
      try {
        await this.command(OP.SYNC, data, 0, 150);
        await sleep(50);
        this.conn.queue.clear(); // drop the extra SYNC replies
        return;
      } catch (e) {
        if (!(e instanceof TimeoutError)) throw e;
      }
    }
    throw new TimeoutError('no answer to SYNC');
  }

  async readReg(address) {
    return (await this.command(OP.READ_REG, u32(address))).value;
  }

  writeReg(address, value) {
    return this.command(OP.WRITE_REG, u32(address, value, 0xffffffff, 0));
  }

  /** Turns off the RTC watchdog and sets the super watchdog to feed itself (esptool's disable_watchdogs). */
  async disableWatchdogs(rtc) {
    await this.writeReg(rtc.wdtProtect, WDT_KEY);
    await this.writeReg(rtc.wdtConfig0, 0);
    await this.writeReg(rtc.wdtProtect, 0);
    await this.writeReg(rtc.swdProtect, SWD_KEY);
    await this.writeReg(rtc.swdConf, (await this.readReg(rtc.swdConf)) | SWD_AUTO_FEED);
    await this.writeReg(rtc.swdProtect, 0);
  }

  async chip() {
    const magic = await this.readReg(CHIP_MAGIC_REG);
    return CHIPS[magic] || `an unknown chip (${hex(magic, 8)})`;
  }

  spiAttach() {
    return this.command(OP.SPI_ATTACH, u32(0, 0));
  }

  spiSetParams(flashSize) {
    // flash id, total size, block size, sector size, page size, status mask
    return this.command(OP.SPI_SET_PARAMS, u32(0, flashSize, 0x10000, 0x1000, 0x100, 0xffff));
  }

  async changeBaud(baud) {
    await this.command(OP.CHANGE_BAUDRATE, u32(baud, 0));
    await this.conn.setBaudRate(baud);
    await sleep(50);
    this.conn.queue.clear();
  }

  deflBegin(size, compressedSize, offset, { encryptFlag = false } = {}) {
    const blocks = Math.ceil(compressedSize / BLOCK);
    const eraseSize = Math.ceil(size / BLOCK) * BLOCK; // the ROM wants the erase size rounded to whole blocks
    const timeout = Math.max(3000, (eraseSize / 1e6) * ERASE_TIMEOUT_PER_MB);
    const words = encryptFlag ? u32(eraseSize, blocks, BLOCK, offset, 0) : u32(eraseSize, blocks, BLOCK, offset);
    return this.command(OP.FLASH_DEFL_BEGIN, words, 0, timeout);
  }

  deflData(block, sequence) {
    const data = new Uint8Array(16 + block.length);
    data.set(u32(block.length, sequence, 0, 0));
    data.set(block, 16);
    return this.command(OP.FLASH_DEFL_DATA, data, checksum(block), 10000);
  }

  async flashMd5(address, size) {
    const timeout = Math.max(3000, (size / 1e6) * 8000);
    const { data } = await this.command(OP.SPI_FLASH_MD5, u32(address, size, 0, 0), 0, timeout);
    return new TextDecoder().decode(data).toLowerCase();
  }
}

/**
 * Writes `image` at `offset` (0 for a merged image), checks it with MD5, and restarts the board.
 * `board.flashSize` is the flash chip size in bytes.
 */
export async function flashEsp32(conn, image, board, { offset = 0, onProgress = () => {}, log = () => {}, fastBaud = 460800 } = {}) {
  if (offset + image.length > board.flashSize) {
    throw new FlashError(`The image is ${image.length} bytes, which doesn't fit in ${board.flashSize / 1048576} MB of flash at ${hex(offset, 5)}.`);
  }
  const usb = isUsbJtagSerial(conn);
  log(usb ? "Resetting the board into its bootloader through the chip's own USB port" : 'Resetting the board into its bootloader');
  const rom = new EspRom(conn);
  let synced = false;
  for (const reset of resetSequences(conn)) {
    await reset(conn);
    try {
      await rom.sync();
      synced = true;
      break;
    } catch (e) {
      if (!(e instanceof TimeoutError)) throw e;
      log('No answer yet, trying again');
    }
  }
  if (!synced) {
    throw new FlashError("The ESP32's bootloader didn't answer. Hold the BOOT button, press Flash, and let go once it starts writing.");
  }

  const chip = await rom.chip();
  log(`Found ${chip}`);
  if (chip !== board.chip) {
    const picked = Object.keys(CHIP_INFO).includes(chip) ? ` Pick the ${chip} board instead.` : '';
    throw new FlashError(`This board has ${chip}, but you picked ${board.name}.${picked}`);
  }
  const info = CHIP_INFO[chip];
  if (usb && info.rtc) {
    log('Turning off the watchdogs for flashing over USB');
    await rom.disableWatchdogs(info.rtc);
  }

  // the chip's own USB port runs at USB speed whatever the baud rate, so only serial chips get switched
  if (fastBaud && !usb && typeof conn.setBaudRate === 'function') {
    log(`Switching to ${fastBaud} baud`);
    await rom.changeBaud(fastBaud);
  }
  await rom.spiAttach();
  await rom.spiSetParams(board.flashSize);

  const compressed = await deflate(image);
  log(`Writing ${image.length} bytes (${compressed.length} compressed) at ${hex(offset, 5)}`);
  await rom.deflBegin(image.length, compressed.length, offset, info);
  const blocks = Math.ceil(compressed.length / BLOCK);
  for (let i = 0; i < blocks; i++) {
    await rom.deflData(compressed.subarray(i * BLOCK, (i + 1) * BLOCK), i);
    onProgress((i + 1) / (blocks + 1), 'Writing');
  }

  log('Checking with MD5');
  const expected = md5(image);
  const actual = await rom.flashMd5(offset, image.length);
  if (actual !== expected) throw new FlashError(`Check failed: the flash's MD5 is ${actual}, expected ${expected}.`);
  onProgress(1, 'Checking');

  log('Restarting the board');
  await hardReset(conn);
  log('Done. The board is running your program.');
}
