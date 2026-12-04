// A software stand-in for the ESP32 family's ROM bootloader, used only by the tests. It answers the
// esptool serial protocol, and models the two ways a host resets it:
//
// - port 'uart': a USB-serial chip with the usual two-transistor circuit on DTR/RTS. The chip reads IO0
//   `enDelayMs` after EN is released, like a board with a slow capacitor on EN.
// - port 'usb-jtag': the S3/C3 USB-Serial/JTAG controller. The model enters download mode when DTR was on
//   just before RTS put the chip in reset, which is what the sequence esptool uses for this port does.
//   This is a model of that sequence, not a description of the silicon.
//
// On 'usb-jtag', the model's watchdog resets the chip partway through a long write unless the host turned
// the RTC watchdog off and the super watchdog to auto-feed first.
import { inflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { ByteQueue } from '../../web/js/bytes.js';

const CHIPS = {
  ESP32: { magic: 0x00f01d83, beginWords: 4 },
  'ESP32-S3': { magic: 0x00000009, beginWords: 5, rtc: { wdtConfig0: 0x60008098, swdConf: 0x600080b4 } },
  'ESP32-C3': { magic: 0x1b31506f, beginWords: 5, rtc: { wdtConfig0: 0x60008090, swdConf: 0x600080ac } },
};

export class FakeEsp32 {
  constructor({ chip = 'ESP32', magic, port = 'uart', enDelayMs = 0, flashSize = 4 * 1024 * 1024, withBaudChange = true } = {}) {
    this.chip = CHIPS[chip] || CHIPS.ESP32;
    this.queue = new ByteQueue();
    this.flash = new Uint8Array(flashSize).fill(0xff);
    this.magic = magic ?? this.chip.magic;
    this.port = port;
    this.enDelayMs = enDelayMs;
    this.usbIds = port === 'usb-jtag' ? { vendorId: 0x303a, productId: 0x1001 } : { vendorId: 0x10c4, productId: 0xea60 };
    this.dtr = false;
    this.rts = false;
    this.en = true;
    this.io0 = true;
    this.inBootloader = false;
    this.synced = false;
    this.attached = false;
    this.baud = 115200;
    this.rx = [];
    this.inPacket = false;
    this.commands = [];
    this.regs = new Map();
    this.resets = 0;
    if (withBaudChange) this.setBaudRate = async baud => (this.baud = baud);
  }

  async setSignals({ dtr, rts }) {
    if (this.port === 'usb-jtag') return this.usbJtagSignals(dtr, rts);
    const en = !(rts && !dtr);
    const io0 = !(dtr && !rts);
    this.io0 = io0;
    if (!en) {
      this.inBootloader = false;
      this.booted = false;
    } else if (!this.en) {
      // coming out of reset: IO0 low selects the bootloader
      if (this.enDelayMs) setTimeout(() => this.boot(!this.io0), this.enDelayMs);
      else this.boot(!io0);
    }
    this.en = en;
  }

  usbJtagSignals(dtr, rts) {
    const resetNow = rts && !dtr;
    const wasReset = this.rts && !this.dtr;
    if (resetNow && !wasReset) {
      this.downloadMode = this.dtr; // DTR on just before the reset
      this.inBootloader = false;
      this.booted = false;
    }
    if (!resetNow && wasReset) this.boot(this.downloadMode);
    this.dtr = dtr;
    this.rts = rts;
  }

  boot(download) {
    this.resets++;
    this.inBootloader = download;
    this.booted = !download;
    this.synced = false;
    this.regs.clear();
  }

  async write(bytes) {
    for (const b of bytes) {
      if (b === 0xc0) {
        if (this.inPacket && this.rx.length) this.handle(this.unslip(this.rx));
        this.inPacket = true;
        this.rx = [];
      } else if (this.inPacket) this.rx.push(b);
    }
  }

  unslip(raw) {
    const out = [];
    for (let i = 0; i < raw.length; i++) {
      if (raw[i] === 0xdb) out.push(raw[++i] === 0xdc ? 0xc0 : 0xdb);
      else out.push(raw[i]);
    }
    return Uint8Array.from(out);
  }

  reply(op, value = 0, data = [], status = [0, 0, 0, 0]) {
    const body = [...data, ...status];
    const p = [0x01, op, body.length & 0xff, body.length >> 8, value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff, ...body];
    const out = [0xc0];
    for (const b of p) out.push(...(b === 0xc0 ? [0xdb, 0xdc] : b === 0xdb ? [0xdb, 0xdd] : [b]));
    out.push(0xc0);
    setTimeout(() => this.queue.push(Uint8Array.from(out)), 1);
  }

  watchdogsOff() {
    const { wdtConfig0, swdConf } = this.chip.rtc;
    return this.regs.get(wdtConfig0) === 0 && ((this.regs.get(swdConf) ?? 0) & 0x80000000) !== 0;
  }

  handle(p) {
    if (!this.inBootloader) return;
    const v = new DataView(p.buffer, p.byteOffset, p.byteLength);
    const op = p[1];
    const size = v.getUint16(2, true);
    const chk = v.getUint32(4, true);
    const data = p.subarray(8, 8 + size);
    const d = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const w = i => d.getUint32(i * 4, true);
    this.commands.push(op);
    if (op !== 0x08 && !this.synced) return; // ignores everything until synced
    switch (op) {
      case 0x08:
        this.synced = true;
        for (let i = 0; i < 8; i++) this.reply(0x08); // the real ROM answers SYNC many times
        return;
      case 0x09:
        if (size !== 16) throw new Error('WRITE_REG takes 4 words');
        this.regs.set(w(0), w(1));
        return this.reply(op);
      case 0x0a:
        return this.reply(0x0a, w(0) === 0x40001000 ? this.magic : this.regs.get(w(0)) ?? 0x04b00000);
      case 0x0d:
        if (size !== 8) throw new Error('ROM SPI_ATTACH takes 8 bytes');
        this.attached = true;
        return this.reply(op);
      case 0x0b:
        if (w(1) !== this.flash.length) throw new Error('wrong flash size');
        return this.reply(op);
      case 0x0f:
        this.reply(op);
        this.pendingBaud = w(0);
        return;
      case 0x10: {
        if (!this.attached) return this.reply(op, 0, [], [1, 0x05]);
        if (size !== this.chip.beginWords * 4) throw new Error(`this ROM's FLASH_DEFL_BEGIN takes ${this.chip.beginWords} words, got ${size / 4}`);
        if (this.chip.beginWords === 5 && w(4) !== 0) throw new Error('asked for encrypted flashing');
        const [eraseSize, , blockSize, offset] = [w(0), w(1), w(2), w(3)];
        if (blockSize !== 0x400) throw new Error('ROM blocks are 1 KB');
        if (eraseSize % 0x400) throw new Error('erase size must be whole blocks');
        this.flash.fill(0xff, offset, offset + eraseSize);
        this.write_ = { offset, chunks: [], next: 0 };
        return this.reply(op);
      }
      case 0x11: {
        const len = w(0);
        const seq = w(1);
        const block = data.subarray(16, 16 + len);
        let c = 0xef;
        for (const b of block) c ^= b;
        if (c !== chk) return this.reply(op, 0, [], [1, 0x07]); // bad checksum
        if (seq !== this.write_.next) return this.reply(op, 0, [], [1, 0x08]);
        if (this.port === 'usb-jtag' && this.chip.rtc && seq === 20 && !this.watchdogsOff()) {
          this.boot(false); // the watchdog fired: the chip restarts and runs its old program
          return;
        }
        this.write_.next++;
        this.write_.chunks.push(Buffer.from(block));
        return this.reply(op);
      }
      case 0x13: {
        // decompress everything written so far before hashing
        if (this.write_) {
          const image = inflateSync(Buffer.concat(this.write_.chunks));
          this.flash.set(image, this.write_.offset);
          this.write_ = null;
        }
        const hash = createHash('md5').update(this.flash.subarray(w(0), w(0) + w(1))).digest('hex');
        return this.reply(op, 0, [...Buffer.from(hash, 'ascii')]);
      }
      default:
        return this.reply(op, 0, [], [1, 0x05]);
    }
  }
}
