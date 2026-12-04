// A software stand-in for an MSP430 FRAM chip's UART bootloader (BSL), wired to a USB-serial adapter
// with DTR to RST and RTS to TEST, used only by the tests. It follows SLAU550: the RST/TEST entry
// sequence, packets with CRC-16-CCITT, ACK bytes, the password, and what a wrong password does on FRAM
// parts (mass erase, no reply, busy for a moment).
import { ByteQueue } from '../../web/js/bytes.js';
import { crc16 } from '../../web/js/flash/msp430bsl.js';

export class FakeMsp430 {
  constructor({ parity = 'even', memory = [[0x1800, 0x1a00], [0x4400, 0x24000]], answers = true } = {}) {
    this.queue = new ByteQueue();
    this.parity = parity;
    this.memory = memory;
    this.fram = new Map(); // address -> byte; unset reads 0xFF
    for (let a = 0x4400; a < 0x4500; a++) this.fram.set(a, 0x12); // an old program
    for (let a = 0xffe0; a < 0x10000; a++) this.fram.set(a, a & 0xff); // its vectors, so the password isn't all 0xFF
    this.answers = answers;
    this.rst = 1;
    this.test = 0;
    this.testEdges = 0;
    this.inBsl = false;
    this.unlocked = false;
    this.busyUntil = 0;
    this.running = false;
    this.rx = [];
    this.log = [];
  }

  read(a) {
    return this.fram.has(a) ? this.fram.get(a) : 0xff;
  }

  async setSignals({ dtr, rts }) {
    const rst = dtr ? 0 : 1; // the adapter's pins go low when the signal is on
    const test = rts ? 0 : 1;
    if (!rst && this.rst) {
      this.testEdges = 0;
      this.inBsl = false;
      this.running = false;
    }
    if (!rst && test && !this.test) this.testEdges++;
    if (rst && !this.rst) {
      // out of reset: the BSL if TEST pulsed twice and is still high, otherwise the program
      this.inBsl = test === 1 && this.testEdges >= 2;
      this.unlocked = false;
      this.running = !this.inBsl;
    }
    this.rst = rst;
    this.test = test;
  }

  out(bytes) {
    setTimeout(() => this.queue.push(Uint8Array.from(bytes)), 1);
  }

  reply(body) {
    const crc = crc16(body);
    this.out([0x00, 0x80, body.length & 0xff, body.length >> 8, ...body, crc & 0xff, crc >> 8]);
  }

  status(code) {
    this.reply([0x3b, code]);
  }

  async write(bytes) {
    if (!this.inBsl || !this.answers || this.parity !== 'even') return;
    this.rx.push(...bytes);
    while (this.rx.length >= 3) {
      if (this.rx[0] !== 0x80) {
        this.rx.shift();
        this.out([0x51]);
        continue;
      }
      const n = this.rx[1] | (this.rx[2] << 8);
      if (this.rx.length < n + 5) return;
      const p = this.rx.splice(0, n + 5);
      const core = p.slice(3, 3 + n);
      if (crc16(core) !== (p[3 + n] | (p[4 + n] << 8))) {
        this.out([0x52]);
        continue;
      }
      this.handle(core);
    }
  }

  inMemory(from, to) {
    return this.memory.some(([a, b]) => from >= a && to <= b);
  }

  handle(core) {
    if (Date.now() < this.busyUntil) return this.log.push('ignored while erasing');
    const [cmd, ...d] = core;
    const addr = d[0] | (d[1] << 8) | (d[2] << 16);
    switch (cmd) {
      case 0x11: {
        const right = d.length === 32 && d.every((b, i) => b === this.read(0xffe0 + i));
        if (right) {
          this.unlocked = true;
          return this.status(0);
        }
        // a wrong password on an FRAM chip erases it and answers nothing
        this.fram.clear();
        this.busyUntil = Date.now() + 300;
        this.log.push('mass erase from a wrong password');
        return;
      }
      case 0x19:
        if (!this.unlocked) return this.status(0x04);
        return this.reply([0x3a, 0x00, 0x08, 0x03, 0x01]);
      case 0x10: {
        if (!this.unlocked) return this.status(0x04);
        const data = d.slice(3);
        if (data.length > 256) return this.status(0x08);
        if (!this.inMemory(addr, addr + data.length)) return this.status(0x06);
        data.forEach((b, i) => this.fram.set(addr + i, b));
        return this.status(0);
      }
      case 0x16: {
        if (!this.unlocked) return this.status(0x04);
        const length = d[3] | (d[4] << 8);
        const bytes = Array.from({ length }, (_, i) => this.read(addr + i));
        const crc = crc16(bytes);
        return this.reply([0x3a, crc & 0xff, crc >> 8]);
      }
      default:
        return this.status(0x07);
    }
  }
}
