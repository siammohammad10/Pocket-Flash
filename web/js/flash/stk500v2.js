// Flashing the Arduino Mega 2560 through its bootloader, which speaks STK500 version 2
// (avrdude's "-c wiring"). Every message is framed:
//
//   0x1B  sequence  size(2 bytes, big-endian)  0x0E  body...  checksum (XOR of everything before it)

import { hexBytes, TimeoutError } from '../bytes.js';
import { resetIntoBootloader, FlashError } from './stk500v1.js';

export const V2 = {
  START: 0x1b,
  TOKEN: 0x0e,
  STATUS_OK: 0x00,
  SIGN_ON: 0x01,
  LOAD_ADDRESS: 0x06,
  ENTER_PROGMODE_ISP: 0x10,
  LEAVE_PROGMODE_ISP: 0x11,
  PROGRAM_FLASH_ISP: 0x13,
  READ_FLASH_ISP: 0x14,
  READ_SIGNATURE_ISP: 0x1b,
};

export function frame(sequence, body) {
  const out = new Uint8Array(body.length + 6);
  out.set([V2.START, sequence & 0xff, (body.length >> 8) & 0xff, body.length & 0xff, V2.TOKEN]);
  out.set(body, 5);
  let sum = 0;
  for (let i = 0; i < out.length - 1; i++) sum ^= out[i];
  out[out.length - 1] = sum;
  return out;
}

export class Stk500v2 {
  constructor(conn) {
    this.conn = conn;
    this.sequence = 0;
  }

  /** Sends one command and returns the body of the reply, checking the frame and the status byte. */
  async command(body, timeoutMs = 1000) {
    const seq = this.sequence;
    this.sequence = (this.sequence + 1) & 0xff;
    await this.conn.write(frame(seq, Uint8Array.from(body)));

    const q = this.conn.queue;
    // skip anything before the start byte
    let start;
    do start = (await q.read(1, timeoutMs))[0];
    while (start !== V2.START);
    const head = await q.read(4, timeoutMs);
    const size = (head[1] << 8) | head[2];
    if (head[3] !== V2.TOKEN) throw new FlashError(`Bad reply from the bootloader (token ${hexBytes([head[3]])}).`);
    const rest = await q.read(size + 1, timeoutMs);
    const reply = rest.subarray(0, size);
    let sum = start ^ head[0] ^ head[1] ^ head[2] ^ head[3];
    for (const b of reply) sum ^= b;
    if (sum !== rest[size]) throw new FlashError('A reply from the bootloader had a bad checksum.');
    if (head[0] !== seq) throw new FlashError(`The bootloader answered message ${head[0]} instead of ${seq}.`);
    if (reply[0] !== body[0]) throw new FlashError(`Asked for command ${hexBytes([body[0]])}, got an answer to ${hexBytes([reply[0]])}.`);
    if (reply[1] !== V2.STATUS_OK) throw new FlashError(`The bootloader refused command ${hexBytes([body[0]])} (status ${hexBytes([reply[1]])}).`);
    return reply;
  }

  async signOn(attempts = 10) {
    for (let i = 0; i < attempts; i++) {
      this.conn.queue.clear();
      try {
        const reply = await this.command([V2.SIGN_ON], 300);
        return new TextDecoder().decode(reply.subarray(3, 3 + reply[2]));
      } catch (e) {
        if (!(e instanceof TimeoutError) && !(e instanceof FlashError)) throw e;
      }
    }
    throw new FlashError("The Mega's bootloader didn't answer. Try pressing its reset button right after you press Flash.");
  }

  async signature() {
    const sig = [];
    for (let i = 0; i < 3; i++) {
      const reply = await this.command([V2.READ_SIGNATURE_ISP, 4, 0x30, 0x00, i, 0x00]);
      sig.push(reply[2]);
    }
    return sig;
  }

  enterProgMode() {
    // timeout, stabDelay, cmdexeDelay, synchLoops, byteDelay, pollValue, pollIndex, then the ISP command
    return this.command([V2.ENTER_PROGMODE_ISP, 200, 100, 25, 32, 0, 0x53, 3, 0xac, 0x53, 0x00, 0x00]);
  }

  leaveProgMode() {
    return this.command([V2.LEAVE_PROGMODE_ISP, 1, 1]);
  }

  /** Word address; the top bit tells the bootloader to also set the high address byte, needed above 128 KB. */
  loadAddress(byteAddress) {
    const word = (byteAddress >>> 1) | 0x80000000;
    return this.command([V2.LOAD_ADDRESS, (word >>> 24) & 0xff, (word >>> 16) & 0xff, (word >>> 8) & 0xff, word & 0xff]);
  }

  programPage(data) {
    const n = data.length;
    // mode 0xC1: page mode, write the page; then the ISP opcodes for load/write/read and poll values
    return this.command([V2.PROGRAM_FLASH_ISP, n >> 8, n & 0xff, 0xc1, 10, 0x40, 0x4c, 0x20, 0x00, 0x00, ...data], 3000);
  }

  async readPage(size) {
    const reply = await this.command([V2.READ_FLASH_ISP, size >> 8, size & 0xff, 0x20]);
    return reply.subarray(2, 2 + size);
  }
}

export async function flashStk500v2(conn, image, board, { onProgress = () => {}, log = () => {}, verify = true } = {}) {
  if (image.length > board.maxSize) {
    throw new FlashError(`The program is ${image.length} bytes, but the ${board.name} only has room for ${board.maxSize}.`);
  }
  log('Resetting the board into its bootloader');
  await resetIntoBootloader(conn);
  const isp = new Stk500v2(conn);
  const name = await isp.signOn();
  log(`Bootloader answered (${name || 'STK500v2'})`);

  const signature = await isp.signature();
  log(`Chip signature ${hexBytes(signature)}`);
  if (board.signature && board.signature.some((b, i) => b !== signature[i])) {
    throw new FlashError(
      `This chip's signature is ${hexBytes(signature)}, but the ${board.name} should be ${hexBytes(board.signature)}. Pick the right board and try again.`,
    );
  }
  await isp.enterProgMode();

  const size = board.pageSize;
  const pages = Math.ceil(image.length / size);
  const total = verify ? pages * 2 : pages;
  let done = 0;
  const pageAt = p => {
    const page = new Uint8Array(size).fill(0xff);
    page.set(image.subarray(p * size, (p + 1) * size));
    return page;
  };

  log(`Writing ${image.length} bytes (${pages} pages of ${size})`);
  for (let p = 0; p < pages; p++) {
    await isp.loadAddress(p * size);
    await isp.programPage(pageAt(p));
    onProgress(++done / total, 'Writing');
  }
  if (verify) {
    log('Reading it back to check');
    for (let p = 0; p < pages; p++) {
      await isp.loadAddress(p * size);
      const read = await isp.readPage(size);
      const expected = pageAt(p);
      for (let i = 0; i < size; i++) {
        if (read[i] !== expected[i]) {
          throw new FlashError(`Check failed at address 0x${(p * size + i).toString(16)}: wrote ${hexBytes([expected[i]])}, read ${hexBytes([read[i]])}`);
        }
      }
      onProgress(++done / total, 'Checking');
    }
  }
  await isp.leaveProgMode();
  log('Done. The board is running your program.');
}
