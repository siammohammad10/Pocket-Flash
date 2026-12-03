// Flashing ESP32 boards through the bootloader in the chip's ROM, the protocol esptool.py speaks.
// Packets are SLIP-framed:
//
//   request:  0x00  command  size(2)  checksum(4)  data
//   reply:    0x01  command  size(2)  value(4)     data, ending in status bytes
//
// PocketFlash talks to the ROM directly (esptool's --no-stub mode) and sends the image compressed.

import { sleep, hex, TimeoutError } from '../bytes.js';
import { FlashError } from './stk500v1.js';
import { md5 } from './md5.js';

export const OP = {
  FLASH_BEGIN: 0x02,
  SYNC: 0x08,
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
   On ESP32 dev boards, two transistors connect DTR and RTS to IO0 and EN:
   EN (reset) goes low when RTS is on and DTR is off; IO0 goes low when DTR is on and RTS is off.
   Releasing EN while IO0 is low starts the ROM bootloader. */

export async function enterBootloader(conn) {
  await conn.setSignals({ dtr: false, rts: true }); // hold the chip in reset
  await sleep(100);
  await conn.setSignals({ dtr: true, rts: false }); // let it run with IO0 low: bootloader
  await sleep(50);
  await conn.setSignals({ dtr: false, rts: false }); // release IO0
  await sleep(50);
  conn.queue.clear();
}

export async function hardReset(conn) {
  await conn.setSignals({ dtr: false, rts: true });
  await sleep(100);
  await conn.setSignals({ dtr: false, rts: false });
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

  async sync(attempts = 7) {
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
    throw new FlashError("The ESP32's bootloader didn't answer. Hold the BOOT button, press Flash, and let go once it starts writing.");
  }

  async readReg(address) {
    return (await this.command(OP.READ_REG, u32(address))).value;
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

  deflBegin(size, compressedSize, offset) {
    const blocks = Math.ceil(compressedSize / BLOCK);
    const eraseSize = Math.ceil(size / BLOCK) * BLOCK; // the ROM wants the erase size rounded to whole blocks
    const timeout = Math.max(3000, (eraseSize / 1e6) * ERASE_TIMEOUT_PER_MB);
    return this.command(OP.FLASH_DEFL_BEGIN, u32(eraseSize, blocks, BLOCK, offset), 0, timeout);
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
  log('Resetting the board into its bootloader');
  await enterBootloader(conn);
  const rom = new EspRom(conn);
  await rom.sync();

  const chip = await rom.chip();
  log(`Found ${chip}`);
  if (chip !== board.chip) {
    throw new FlashError(`This board has ${chip}, but you picked ${board.name}. PocketFlash supports the original ESP32 so far.`);
  }

  if (fastBaud && typeof conn.setBaudRate === 'function') {
    log(`Switching to ${fastBaud} baud`);
    await rom.changeBaud(fastBaud);
  }
  await rom.spiAttach();
  await rom.spiSetParams(board.flashSize);

  const compressed = await deflate(image);
  log(`Writing ${image.length} bytes (${compressed.length} compressed) at ${hex(offset, 5)}`);
  await rom.deflBegin(image.length, compressed.length, offset);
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
