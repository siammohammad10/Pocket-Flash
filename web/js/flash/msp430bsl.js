// Flashing MSP430 FRAM chips (FR5xx and FR6xx, like the MSP430FR6989) through the bootloader in their ROM,
// the BSL, over UART at 9600 baud, 8 data bits, even parity. This is the protocol in TI's "MSP430 FRAM
// Device Bootloader (BSL) User's Guide" (SLAU550), the one TI's BSL Scripter speaks.
//
//   to the BSL:   0x80  length(2, little-endian)  command  data...  CRC(2, little-endian)
//   back:         0x00 (ACK) or an error byte, then for most commands a packet in the same shape
//
// The CRC is CRC-16-CCITT starting at 0xFFFF, over the command and data.
//
// Wiring: a 3.3 V USB-serial adapter's DTR goes to RST and RTS to TEST, and TX/RX cross over to the chip's
// BSL pins. The adapter's DTR and RTS pins go low when the signal is on, so "on" holds the chip in reset.

import { sleep, hex, hexBytes, TimeoutError } from '../bytes.js';
import { FlashError } from './stk500v1.js';

export const BSL = {
  RX_DATA: 0x10,
  RX_PASSWORD: 0x11,
  MASS_ERASE: 0x15,
  CRC_CHECK: 0x16,
  LOAD_PC: 0x17,
  TX_DATA: 0x18,
  TX_VERSION: 0x19,
  DATA_REPLY: 0x3a,
  MESSAGE_REPLY: 0x3b,
};

const ACK_ERRORS = {
  0x51: 'the packet header was wrong',
  0x52: 'the checksum was wrong',
  0x53: 'the packet was empty',
  0x54: 'the packet was too big',
  0x55: 'an unknown error',
  0x56: 'an unknown baud rate',
};
const STATUS = {
  0x01: 'the memory write check failed',
  0x02: 'a flash fail bit was set',
  0x03: 'the voltage changed while writing',
  0x04: 'it is locked (the password was not accepted)',
  0x05: 'the password was wrong',
  0x06: 'writing there is not allowed',
  0x07: 'it does not know that command',
  0x08: 'the packet was too long for it',
};

const BLOCK = 240; // data bytes per RX_DATA packet; the BSL's buffer holds 256 plus the header
export const DEFAULT_PASSWORD = new Uint8Array(32).fill(0xff); // the interrupt vectors of an erased chip

/** CRC-16-CCITT, starting at 0xFFFF: what the BSL uses for packets and for its CRC check command. */
export function crc16(bytes, crc = 0xffff) {
  for (const b of bytes) {
    let x = ((crc >> 8) ^ b) & 0xff;
    x ^= x >> 4;
    crc = ((crc << 8) ^ (x << 12) ^ (x << 5) ^ x) & 0xffff;
  }
  return crc;
}

export function packet(core) {
  const crc = crc16(core);
  return Uint8Array.from([0x80, core.length & 0xff, core.length >> 8, ...core, crc & 0xff, crc >> 8]);
}

const addr3 = a => [a & 0xff, (a >> 8) & 0xff, (a >> 16) & 0xff];

/* ---------- Entering the BSL ----------
   The chip starts its BSL when TEST pulses high twice while RST is low, and RST goes high while TEST is
   still high (SLAU550, "BSL invocation"). Through the adapter: DTR on = RST low, RTS on = TEST low. */

const pins = ({ rst, test }) => ({ dtr: !rst, rts: !test });

export async function enterBsl(conn) {
  await conn.setSignals(pins({ rst: 0, test: 0 }));
  await sleep(20);
  await conn.setSignals(pins({ rst: 0, test: 1 }));
  await sleep(10);
  await conn.setSignals(pins({ rst: 0, test: 0 }));
  await sleep(10);
  await conn.setSignals(pins({ rst: 0, test: 1 }));
  await sleep(10);
  await conn.setSignals(pins({ rst: 1, test: 1 }));
  await sleep(10);
  await conn.setSignals(pins({ rst: 1, test: 0 }));
  await sleep(100);
  conn.queue.clear();
}

/** A normal reset: RST low then high with TEST low, so the chip runs its program. */
export async function resetMsp430(conn) {
  await conn.setSignals(pins({ rst: 0, test: 0 }));
  await sleep(50);
  await conn.setSignals(pins({ rst: 1, test: 0 }));
}

export class Msp430Bsl {
  constructor(conn) {
    this.conn = conn;
  }

  /** Sends a command. With `reply`, reads the BSL's answer packet and returns its body. */
  async command(core, { reply = true, timeoutMs = 1000 } = {}) {
    const q = this.conn.queue;
    await this.conn.write(packet(core));
    const ack = (await q.read(1, timeoutMs))[0];
    if (ack !== 0x00) {
      throw new FlashError(`The MSP430's bootloader refused command ${hex(core[0])}: ${ACK_ERRORS[ack] || `error ${hex(ack)}`}.`);
    }
    if (!reply) return null;
    const head = await q.read(3, timeoutMs);
    if (head[0] !== 0x80) throw new FlashError(`The MSP430's bootloader sent a reply that doesn't start with 0x80 (${hexBytes([head[0]])}).`);
    const length = head[1] | (head[2] << 8);
    const rest = await q.read(length + 2, timeoutMs);
    const body = rest.subarray(0, length);
    if (crc16(body) !== (rest[length] | (rest[length + 1] << 8))) throw new FlashError("A reply from the MSP430's bootloader had a bad checksum.");
    return body;
  }

  /** Commands answered with a one-byte status message. */
  async message(core, opts) {
    const body = await this.command(core, opts);
    if (body[0] !== BSL.MESSAGE_REPLY) throw new FlashError(`Expected a status message, got reply ${hex(body[0])}.`);
    if (body[1] !== 0) {
      const error = new FlashError(`The MSP430's bootloader said ${STATUS[body[1]] || `error ${hex(body[1])}`}.`);
      error.status = body[1];
      throw error;
    }
  }

  async version() {
    const body = await this.command([BSL.TX_VERSION]);
    return [...body.subarray(1)];
  }

  password(bytes = DEFAULT_PASSWORD) {
    return this.message([BSL.RX_PASSWORD, ...bytes]);
  }

  async write(address, data) {
    for (let o = 0; o < data.length; o += BLOCK) {
      await this.message([BSL.RX_DATA, ...addr3(address + o), ...data.subarray(o, o + BLOCK)]);
    }
  }

  async crc(address, length) {
    const body = await this.command([BSL.CRC_CHECK, ...addr3(address), length & 0xff, length >> 8], { timeoutMs: 3000 });
    if (body[0] !== BSL.DATA_REPLY) throw new FlashError(`Expected CRC data, got reply ${hex(body[0])}.`);
    return body[1] | (body[2] << 8);
  }
}

/**
 * Unlocks the BSL. The password is the chip's 32 bytes of interrupt vectors, which PocketFlash doesn't know,
 * so it does what TI's BSL Scripter does for FRAM chips: send a wrong password, which makes the chip erase
 * its FRAM (and answer nothing), wait, then send the erased chip's password of 32 0xFF bytes.
 */
export async function unlockByErasing(bsl, { log = () => {}, waitMs = 2000 } = {}) {
  const wrong = new Uint8Array(32).fill(0x5a);
  wrong[31] = 0xa5;
  try {
    await bsl.password(wrong); // only answers if this really was the password, which is unlikely
  } catch (e) {
    if (!(e instanceof TimeoutError) && !(e instanceof FlashError)) throw e;
  }
  log('Erasing the chip');
  await sleep(waitMs);
  bsl.conn.queue.clear();
  await bsl.password(DEFAULT_PASSWORD);
}

/** Checks the program doesn't write anywhere it shouldn't. Returns the segments to write. */
export function checkSegments(segments, board) {
  for (const { at, data } of segments) {
    const end = at + data.length;
    if (!board.memory.some(([from, to]) => at >= from && end <= to)) {
      throw new FlashError(`The program writes to 0x${at.toString(16)}–0x${(end - 1).toString(16)}, outside the ${board.name}'s memory.`);
    }
    // 0xFF80–0xFF8F hold the JTAG and BSL signatures. Wrong values there can lock the chip for good.
    for (let a = Math.max(at, 0xff80); a < Math.min(end, 0xff90); a++) {
      if (data[a - at] !== 0xff) {
        throw new FlashError(
          `The program sets the security signatures at 0x${a.toString(16)}, which can lock the chip for good. PocketFlash won't write those.`,
        );
      }
    }
  }
  return segments;
}

/**
 * Flashes an MSP430 FRAM chip through its BSL. `segments` are the ranges from the .hex file.
 * `conn` must be open at 9600 baud with even parity.
 */
export async function flashMsp430(conn, segments, board, { onProgress = () => {}, log = () => {}, eraseWaitMs = 2000 } = {}) {
  checkSegments(segments, board);
  if (conn.parity && conn.parity !== 'even') throw new FlashError('The MSP430 bootloader needs even parity.');

  const bsl = new Msp430Bsl(conn);
  log('Starting the bootloader (RST and TEST)');
  let version = null;
  for (let attempt = 0; attempt < 2 && !version; attempt++) {
    await enterBsl(conn);
    try {
      await unlockByErasing(bsl, { log, waitMs: eraseWaitMs });
      version = await bsl.version();
    } catch (e) {
      if (!(e instanceof TimeoutError) && !(e instanceof FlashError)) throw e;
      if (attempt === 1) {
        throw new FlashError(
          "The MSP430's bootloader didn't answer. Check the wiring (DTR to RST, RTS to TEST, TX and RX crossed to the BSL pins), that the LaunchPad's RST and TEST jumpers are off, and that the adapter is set to 3.3 V.",
        );
      }
      log('No answer yet, trying again');
    }
  }
  log(`Bootloader version ${hexBytes(version)}`);

  const total = segments.reduce((n, s) => n + s.data.length, 0);
  let done = 0;
  log(`Writing ${total} bytes in ${segments.length} ${segments.length === 1 ? 'range' : 'ranges'}`);
  for (const { at, data } of segments) {
    for (let o = 0; o < data.length; o += BLOCK) {
      const block = data.subarray(o, o + BLOCK);
      await bsl.write(at + o, block);
      done += block.length;
      onProgress((done / total) * 0.95, 'Writing');
    }
  }

  log('Checking with the bootloader\'s CRC');
  for (const { at, data } of segments) {
    for (let o = 0; o < data.length; o += 0x8000) {
      const part = data.subarray(o, o + 0x8000);
      const got = await bsl.crc(at + o, part.length);
      const expected = crc16(part);
      if (got !== expected) {
        throw new FlashError(`Check failed for 0x${(at + o).toString(16)}–0x${(at + o + part.length - 1).toString(16)}: CRC ${hex(got, 4)}, expected ${hex(expected, 4)}.`);
      }
    }
  }
  onProgress(1, 'Checking');

  log('Restarting the chip');
  await resetMsp430(conn);
  log('Done. The MSP430 is running your program.');
}
