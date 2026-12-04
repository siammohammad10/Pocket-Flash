// A software stand-in for an iCE40 board's programming side, used only by the tests: an FTDI chip's
// MPSSE engine on port A, wired the way the iCEBreaker and UPduino wire it to the SPI flash and the FPGA.
// The flash follows the common 25-series command set; the FPGA configures from flash when CRESET goes high,
// if the flash holds something that looks like a bitstream.
import { ByteQueue } from '../../web/js/bytes.js';

const CS = 0x10;
const CDONE = 0x40;
const CRESET = 0x80;

class SpiFlash {
  constructor({ size, id, stuckAt = null, initial = 'random' }) {
    this.data = new Uint8Array(size);
    if (initial === 'random') for (let i = 0; i < size; i += 4096) this.data.fill((i * 7) & 0xff, i, i + 4096);
    else this.data.fill(0xff);
    this.id = id;
    this.stuckAt = stuckAt; // an address whose bit 0 is stuck at 0
    this.poweredDown = true; // the FPGA leaves it powered down after configuring, sometimes
    this.wel = false;
    this.busyPolls = 0;
    this.log = [];
  }

  begin() {
    this.bytes = [];
  }

  /** One byte in from MOSI; returns the byte on MISO. */
  exchange(b) {
    const n = this.bytes.length;
    this.bytes.push(b);
    const op = this.bytes[0];
    if (this.poweredDown) return 0xff;
    if (op === 0x9f) return n >= 1 && n <= 3 ? this.id[n - 1] : 0xff;
    if (op === 0x05) return n >= 1 ? (this.busyPolls > 0 ? 1 : 0) | (this.wel ? 2 : 0) : 0xff;
    if (op === 0x03 && n >= 4) {
      const addr = ((this.bytes[1] << 16) | (this.bytes[2] << 8) | this.bytes[3]) + (n - 4);
      return this.data[addr % this.data.length];
    }
    return 0xff;
  }

  end() {
    const [op, ...rest] = this.bytes;
    if (op === undefined) return;
    if (this.poweredDown) {
      if (op === 0xab) this.poweredDown = false;
      return;
    }
    if (op === 0x05) {
      if (this.busyPolls > 0) this.busyPolls--;
      return;
    }
    if (this.busyPolls > 0) {
      this.log.push(`ignored ${op.toString(16)} while busy`);
      return;
    }
    const addr = (rest[0] << 16) | (rest[1] << 8) | rest[2];
    switch (op) {
      case 0x06:
        this.wel = true;
        return;
      case 0xb9:
        this.poweredDown = true;
        return;
      case 0xd8:
        if (!this.wel) return this.log.push('erase without write enable');
        this.data.fill(0xff, addr & ~0xffff, (addr & ~0xffff) + 0x10000);
        this.wel = false;
        this.busyPolls = 3;
        return;
      case 0x02: {
        if (!this.wel) return this.log.push('program without write enable');
        const payload = rest.slice(3);
        if (payload.length > 256) this.log.push('program longer than a page');
        const page = addr & ~0xff;
        payload.forEach((v, i) => {
          const a = page + (((addr & 0xff) + i) & 0xff); // wraps within the page, like a real flash
          let value = this.data[a] & v; // programming can only clear bits
          if (a === this.stuckAt) value &= 0xfe;
          this.data[a] = value;
        });
        this.wel = false;
        this.busyPolls = 2;
        return;
      }
      default:
        return; // 0xFF resets, 0x9F, 0x03 have nothing to do at the end
    }
  }
}

export class FakeIce40Board {
  constructor({ flashSize = 16 * 1024 * 1024, flashId = [0xef, 0x40, 0x18], noFlash = false, stuckAt = null, fpgaRejects = false, mpsse = true } = {}) {
    this.queue = new ByteQueue();
    this.highSpeed = true;
    this.flash = new SpiFlash({ size: flashSize, id: noFlash ? [0xff, 0xff, 0xff] : flashId, stuckAt });
    if (noFlash) this.flash.exchange = () => 0xff;
    this.fpgaRejects = fpgaRejects;
    this.mpsse = mpsse;
    this.value = 0;
    this.direction = 0;
    this.cdone = true; // running an old design
    this.pending = [];
    this.problems = [];
  }

  level(mask) {
    return this.direction & mask ? (this.value & mask ? 1 : 0) : 1; // released lines are pulled up
  }

  setLow(value, direction) {
    const csBefore = this.level(CS);
    const cresetBefore = this.level(CRESET);
    this.value = value;
    this.direction = direction;
    const cs = this.level(CS);
    const creset = this.level(CRESET);
    if (!creset) this.cdone = false; // in reset
    if (csBefore && !cs) this.flash.begin();
    if (!csBefore && cs) this.flash.end();
    if (!cresetBefore && creset) {
      // the FPGA wakes the flash and reads its configuration
      this.flash.poweredDown = false;
      const d = this.flash.data;
      const synced = [...d.subarray(0, 256)].some((b, i) => b === 0x7e && d[i + 1] === 0xaa && d[i + 2] === 0x99 && d[i + 3] === 0x7e);
      this.cdone = synced && !this.fpgaRejects;
    }
  }

  out(bytes) {
    setTimeout(() => this.queue.push(Uint8Array.from(bytes)), 1);
  }

  async write(bytes) {
    if (!this.mpsse) return;
    this.pending.push(...bytes);
    const p = this.pending;
    while (p.length) {
      const cmd = p[0];
      const need = { 0x80: 3, 0x81: 1, 0x86: 3, 0x87: 1, 0x8a: 1, 0x8b: 1 }[cmd];
      if (cmd === 0x11 || cmd === 0x31) {
        if (p.length < 3) return;
        const n = p[1] + (p[2] << 8) + 1;
        if (p.length < 3 + n) return;
        const data = p.splice(0, 3 + n).slice(3);
        if (!this.level(CRESET)) {
          // fine: the FPGA is in reset and off the bus
        } else this.problems.push('SPI traffic while the FPGA was running');
        const miso = data.map(b => (this.level(CS) ? 0xff : this.flash.exchange(b)));
        if (cmd === 0x31) this.out(miso);
        continue;
      }
      if (need === undefined) {
        p.shift();
        this.out([0xfa, cmd]); // bad command
        continue;
      }
      if (p.length < need) return;
      const args = p.splice(0, need);
      if (cmd === 0x80) this.setLow(args[1], args[2]);
      else if (cmd === 0x81) this.out([(this.value & this.direction) | (~this.direction & 0x3c) | (this.cdone ? CDONE : 0)]);
      else if (cmd === 0x8b) this.divideBy5 = true;
      else if (cmd === 0x8a) this.divideBy5 = false;
      else if (cmd === 0x86) this.spiHz = (this.divideBy5 ? 12e6 : 60e6) / ((1 + (args[1] | (args[2] << 8))) * 2);
    }
  }
}
