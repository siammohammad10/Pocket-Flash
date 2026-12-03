// A software stand-in for the ESP32's ROM bootloader, used only by the tests.
// It follows the auto-reset circuit on DTR/RTS, and answers the esptool serial protocol.
import { inflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { ByteQueue } from '../web/js/bytes.js';

export class FakeEsp32 {
  constructor({ magic = 0x00f01d83, flashSize = 4 * 1024 * 1024, withBaudChange = true } = {}) {
    this.queue = new ByteQueue();
    this.flash = new Uint8Array(flashSize).fill(0xff);
    this.magic = magic;
    this.en = true;
    this.io0 = true;
    this.inBootloader = false;
    this.synced = false;
    this.attached = false;
    this.baud = 115200;
    this.rx = [];
    this.inPacket = false;
    this.commands = [];
    if (withBaudChange) this.setBaudRate = async baud => (this.baud = baud);
  }

  async setSignals({ dtr, rts }) {
    const en = !(rts && !dtr);
    const io0 = !(dtr && !rts);
    if (en && !this.en) {
      // coming out of reset: IO0 low selects the bootloader
      this.inBootloader = !io0;
      this.synced = false;
      this.booted = io0;
    }
    this.en = en;
    this.io0 = io0;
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
      case 0x0a:
        return this.reply(0x0a, w(0) === 0x40001000 ? this.magic : 0);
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
        if (size !== 16) throw new Error('ESP32 ROM FLASH_DEFL_BEGIN takes 4 words');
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
