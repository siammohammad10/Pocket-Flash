// Flashing iCE40 FPGA boards (iCEBreaker, UPduino) the way icestorm's iceprog does. The board's FTDI chip
// runs in MPSSE mode, a small command engine that clocks out SPI, and talks to the SPI flash the FPGA
// configures itself from. The FPGA is held in reset while that happens, so it stays off the SPI bus.
//
// FTDI port A pins: ADBUS0 SCK, ADBUS1 MOSI (to the flash), ADBUS2 MISO, ADBUS4 flash CS,
// ADBUS6 CDONE (high once the FPGA has configured), ADBUS7 CRESET (low holds the FPGA in reset).

import { sleep, hexBytes } from '../bytes.js';
import { FlashError } from './stk500v1.js';

export const MPSSE = {
  SET_LOW: 0x80, // value, direction
  READ_LOW: 0x81,
  CLOCK_DIVISOR: 0x86, // low, high
  SEND_IMMEDIATE: 0x87,
  DIVIDE_BY_5_OFF: 0x8a,
  DIVIDE_BY_5_ON: 0x8b,
  // data out on the falling edge, in on the rising edge, most significant bit first: SPI mode 0
  WRITE_BYTES: 0x11,
  READ_WRITE_BYTES: 0x31,
  BAD_COMMAND_PROBE: 0xaa,
};

export const FLASH = {
  WRITE_ENABLE: 0x06,
  READ_STATUS: 0x05,
  PAGE_PROGRAM: 0x02,
  READ: 0x03,
  ERASE_64K: 0xd8,
  READ_ID: 0x9f,
  POWER_UP: 0xab,
  POWER_DOWN: 0xb9,
};

const CS = 0x10;
const CDONE = 0x40;
const CRESET = 0x80;
const PAGE = 256;
const BLOCK = 0x10000;

/** Bitstreams from icepack start with a comment block and then the sync word 7E AA 99 7E. */
export function isIce40Bitstream(bytes) {
  const head = bytes.subarray(0, 256);
  for (let i = 0; i + 4 <= head.length; i++) {
    if (head[i] === 0x7e && head[i + 1] === 0xaa && head[i + 2] === 0x99 && head[i + 3] === 0x7e) return true;
  }
  return false;
}

/** MPSSE commands over a connection with `write(bytes)` and a `queue` of what the chip sends back. */
export class Mpsse {
  constructor(conn, { highSpeed = true } = {}) {
    this.conn = conn;
    this.highSpeed = highSpeed;
  }

  async read(n, timeoutMs = 2000) {
    return this.conn.queue.read(n, timeoutMs);
  }

  /** Checks the engine is listening: an unknown command comes back as FA and the command. */
  async sync() {
    this.conn.queue.clear();
    await this.conn.write(Uint8Array.of(MPSSE.BAD_COMMAND_PROBE, MPSSE.SEND_IMMEDIATE));
    const reply = await this.read(2, 1000).catch(() => null);
    if (!reply || reply[0] !== 0xfa || reply[1] !== MPSSE.BAD_COMMAND_PROBE) {
      throw new FlashError("The board's FTDI chip didn't switch to SPI mode. Unplug the board, plug it back in, and try again.");
    }
  }

  /** 6 MHz SPI, like iceprog: the 60 MHz clock divided by 5, then by 2. */
  async setClock() {
    const commands = [MPSSE.CLOCK_DIVISOR, 0x00, 0x00];
    if (this.highSpeed) commands.unshift(MPSSE.DIVIDE_BY_5_ON);
    await this.conn.write(Uint8Array.from(commands));
  }

  /**
   * CS and CRESET are pulled up on the boards. Like iceprog, a line is driven only to pull it low,
   * and released (made an input) to let it go high.
   */
  async setPins({ cs, creset }) {
    let direction = 0x03; // SCK and MOSI are outputs
    if (!cs) direction |= CS;
    if (!creset) direction |= CRESET;
    await this.conn.write(Uint8Array.of(MPSSE.SET_LOW, 0x00, direction));
  }

  async cdone() {
    await this.conn.write(Uint8Array.of(MPSSE.READ_LOW, MPSSE.SEND_IMMEDIATE));
    return ((await this.read(1))[0] & CDONE) !== 0;
  }

  /** Clocks bytes out and returns what came back, in one chip-select. */
  async transfer(bytes, { read = true } = {}) {
    const n = bytes.length;
    const command = new Uint8Array(3 + n + (read ? 1 : 0));
    command.set([read ? MPSSE.READ_WRITE_BYTES : MPSSE.WRITE_BYTES, (n - 1) & 0xff, (n - 1) >> 8]);
    command.set(bytes, 3);
    if (read) command[3 + n] = MPSSE.SEND_IMMEDIATE;
    await this.conn.write(command);
    return read ? this.read(n) : null;
  }
}

/** The SPI flash on the board, reached through MPSSE with the FPGA held in reset. */
export class SpiFlash {
  constructor(mpsse) {
    this.m = mpsse;
  }

  async command(bytes, opts) {
    await this.m.setPins({ cs: false, creset: false });
    const reply = await this.m.transfer(Uint8Array.from(bytes), opts);
    await this.m.setPins({ cs: true, creset: false });
    return reply;
  }

  /** Wakes the flash and gets it out of any continuous-read mode the FPGA left it in. */
  async wake() {
    await this.command(new Array(8).fill(0xff));
    await this.command([FLASH.POWER_UP]);
    await sleep(1);
  }

  async id() {
    return [...(await this.command([FLASH.READ_ID, 0, 0, 0])).subarray(1)];
  }

  async writeEnable() {
    await this.command([FLASH.WRITE_ENABLE]);
  }

  async status() {
    return (await this.command([FLASH.READ_STATUS, 0]))[1];
  }

  /** Waits for an erase or write to finish (the busy bit clears). */
  async waitReady(timeoutMs = 5000) {
    const deadline = Date.now() + timeoutMs;
    while ((await this.status()) & 1) {
      if (Date.now() > deadline) throw new FlashError("The board's flash chip stayed busy. Unplug the board and try again.");
      await sleep(1);
    }
  }

  async erase64k(address) {
    await this.writeEnable();
    await this.command([FLASH.ERASE_64K, address >> 16, (address >> 8) & 0xff, address & 0xff], { read: false });
    await this.waitReady(5000);
  }

  async program(address, data) {
    await this.writeEnable();
    await this.command([FLASH.PAGE_PROGRAM, address >> 16, (address >> 8) & 0xff, address & 0xff, ...data], { read: false });
    await this.waitReady(1000);
  }

  async read(address, length) {
    const reply = await this.command([FLASH.READ, address >> 16, (address >> 8) & 0xff, address & 0xff, ...new Array(length).fill(0)]);
    return reply.subarray(4);
  }

  async powerDown() {
    await this.command([FLASH.POWER_DOWN], { read: false });
  }
}

/**
 * Writes a bitstream to the board's flash at address 0, reads it back, then lets the FPGA configure from it
 * and checks CDONE. `conn` is an FTDI port in MPSSE mode (see FtdiMpsse in usb/drivers.js).
 */
export async function flashIce40(conn, bitstream, board, { onProgress = () => {}, log = () => {}, verify = true } = {}) {
  if (!isIce40Bitstream(bitstream)) {
    throw new FlashError("This file isn't an iCE40 bitstream. Use the .bin that icepack makes.");
  }
  if (bitstream.length > board.flashSize) {
    throw new FlashError(`The bitstream is ${bitstream.length} bytes, more than the board's ${board.flashSize / 1048576} MB flash.`);
  }
  const mpsse = new Mpsse(conn, { highSpeed: conn.highSpeed !== false });
  await mpsse.sync();
  await mpsse.setClock();

  log('Holding the FPGA in reset');
  await mpsse.setPins({ cs: true, creset: false });
  await sleep(250);

  const flash = new SpiFlash(mpsse);
  await flash.wake();
  const id = await flash.id();
  if (id.every(b => b === 0xff) || id.every(b => b === 0x00)) {
    throw new FlashError("The board's flash chip didn't answer. Check the cable, and that nothing else is using the board.");
  }
  log(`Flash chip ${hexBytes(id)}`);

  const blocks = Math.ceil(bitstream.length / BLOCK);
  const pages = Math.ceil(bitstream.length / PAGE);
  const total = blocks + pages * (verify ? 2 : 1);
  let done = 0;

  log(`Erasing ${blocks * 64} KB`);
  for (let b = 0; b < blocks; b++) {
    await flash.erase64k(b * BLOCK);
    onProgress(++done / total, 'Erasing');
  }

  log(`Writing ${bitstream.length} bytes`);
  for (let p = 0; p < pages; p++) {
    await flash.program(p * PAGE, bitstream.subarray(p * PAGE, (p + 1) * PAGE));
    onProgress(++done / total, 'Writing');
  }

  if (verify) {
    log('Reading it back to check');
    for (let p = 0; p < pages; p++) {
      const expected = bitstream.subarray(p * PAGE, (p + 1) * PAGE);
      const got = await flash.read(p * PAGE, expected.length);
      const bad = expected.findIndex((b, i) => b !== got[i]);
      if (bad >= 0) {
        const at = p * PAGE + bad;
        throw new FlashError(`Check failed at 0x${at.toString(16)}: wrote ${hexBytes([expected[bad]])}, read ${hexBytes([got[bad]])}.`);
      }
      onProgress(++done / total, 'Checking');
    }
  }

  await flash.powerDown();
  log('Letting the FPGA start');
  await mpsse.setPins({ cs: true, creset: true });
  await sleep(250);
  if (!(await mpsse.cdone())) {
    throw new FlashError("The flash was written and checked, but the FPGA didn't configure from it (CDONE stayed low). Check that the design is for this board.");
  }
  log('Done. The FPGA is running your design.');
}
