// A software stand-in for the Arduino Mega 2560's STK500v2 ("wiring") bootloader, used only by the tests.
import { ByteQueue } from '../../web/js/bytes.js';

export class FakeWiring {
  constructor({ signature = [0x1e, 0x98, 0x01], flashSize = 256 * 1024, badChecksumOnce = false } = {}) {
    this.queue = new ByteQueue();
    this.flash = new Uint8Array(flashSize).fill(0xff);
    this.signature = signature;
    this.inBootloader = false;
    this.dtr = false;
    this.address = 0;
    this.badChecksumOnce = badChecksumOnce;
    this.addresses = [];
  }

  async setSignals({ dtr }) {
    if (dtr && !this.dtr) this.inBootloader = true;
    this.dtr = dtr;
  }

  async write(bytes) {
    if (!this.inBootloader) return;
    if (bytes[0] !== 0x1b || bytes[4] !== 0x0e) throw new Error('bad frame start');
    const size = (bytes[2] << 8) | bytes[3];
    let sum = 0;
    for (let i = 0; i < 5 + size; i++) sum ^= bytes[i];
    if (sum !== bytes[5 + size]) throw new Error('host sent a bad checksum');
    const seq = bytes[1];
    const body = bytes.subarray(5, 5 + size);
    const reply = data => {
      const out = [0x1b, seq, data.length >> 8, data.length & 0xff, 0x0e, ...data];
      let c = 0;
      for (const b of out) c ^= b;
      if (this.badChecksumOnce) {
        this.badChecksumOnce = false;
        c ^= 0xff;
      }
      setTimeout(() => this.queue.push(Uint8Array.from([...out, c])), 1);
    };
    const cmd = body[0];
    switch (cmd) {
      case 0x01:
        return reply([0x01, 0x00, 8, ...new TextEncoder().encode('AVRISP_2')]);
      case 0x1b:
        return reply([0x1b, 0x00, this.signature[body[4]], 0x00]);
      case 0x10:
      case 0x11:
        if (cmd === 0x11) this.inBootloader = false;
        return reply([cmd, 0x00]);
      case 0x06: {
        const word = ((body[1] << 24) | (body[2] << 16) | (body[3] << 8) | body[4]) >>> 0;
        if (!(word & 0x80000000)) throw new Error('expected the extended-address bit');
        this.address = (word & 0x7fffffff) * 2;
        this.addresses.push(this.address);
        return reply([0x06, 0x00]);
      }
      case 0x13: {
        const n = (body[1] << 8) | body[2];
        this.flash.set(body.subarray(10, 10 + n), this.address);
        return reply([0x13, 0x00]);
      }
      case 0x14: {
        const n = (body[1] << 8) | body[2];
        return reply([0x14, 0x00, ...this.flash.subarray(this.address, this.address + n), 0x00]);
      }
      default:
        return reply([cmd, 0xc0]); // STATUS_CMD_FAILED
    }
  }
}
