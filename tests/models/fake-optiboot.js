// A software stand-in for an Arduino's Optiboot bootloader, used only by the tests.
// It answers STK500v1 commands the way the real bootloader does and keeps a copy of flash.
// With `startupMs`, the bootloader takes that long to start after a reset (Optiboot blinks the LED first),
// and commands sent meanwhile wait in the serial buffer and are all answered once it starts, as on a real
// board, where an emulated ATmega328P running the real Optiboot did exactly that.

import { ByteQueue } from '../../web/js/bytes.js';

export class FakeOptiboot {
  constructor({ signature = [0x1e, 0x95, 0x0f], flashSize = 32768, pageSize = 128, dropFirstSyncs = 0, corruptAt = -1, startupMs = 0 } = {}) {
    this.queue = new ByteQueue();
    this.flash = new Uint8Array(flashSize).fill(0xff);
    this.signature = signature;
    this.pageSize = pageSize;
    this.inBootloader = false;
    this.dtr = false;
    this.dropFirstSyncs = dropFirstSyncs;
    this.corruptAt = corruptAt;
    this.address = 0;
    this.progMode = false;
    this.log = [];
    this.startupMs = startupMs;
    this.startsAt = 0;
    this.waiting = [];
  }

  async setSignals({ dtr }) {
    // A rising DTR edge resets the chip into the bootloader.
    if (dtr && !this.dtr) {
      this.inBootloader = true;
      this.startsAt = Date.now() + this.startupMs;
      this.waiting = [];
    }
    this.dtr = dtr;
  }

  async write(bytes) {
    if (!this.inBootloader) return; // the sketch is running and ignores us
    const wait = this.startsAt - Date.now();
    if (wait > 0) {
      // still starting: the bytes wait in the buffer, and are all answered once it starts
      if (!this.waiting.length) setTimeout(() => this.waiting.splice(0).forEach(b => this.handle(b)), wait);
      this.waiting.push(Uint8Array.from(bytes));
      return;
    }
    this.handle(bytes);
  }

  handle(bytes) {
    const cmd = bytes[0];
    this.log.push(cmd);
    const reply = (...data) => setTimeout(() => this.queue.push(Uint8Array.of(0x14, ...data, 0x10)), 1);
    switch (cmd) {
      case 0x30:
        if (this.dropFirstSyncs > 0) {
          this.dropFirstSyncs--;
          return;
        }
        return reply();
      case 0x75:
        return reply(...this.signature);
      case 0x50:
        this.progMode = true;
        return reply();
      case 0x51:
        this.progMode = false;
        this.inBootloader = false;
        return reply();
      case 0x55:
        this.address = (bytes[1] | (bytes[2] << 8)) * 2;
        return reply();
      case 0x64: {
        const size = (bytes[1] << 8) | bytes[2];
        const data = bytes.subarray(4, 4 + size);
        this.flash.set(data, this.address);
        if (this.corruptAt >= this.address && this.corruptAt < this.address + size) this.flash[this.corruptAt] ^= 0xff;
        return reply();
      }
      case 0x74: {
        const size = (bytes[1] << 8) | bytes[2];
        return reply(...this.flash.subarray(this.address, this.address + size));
      }
      default:
        return reply();
    }
  }
}
