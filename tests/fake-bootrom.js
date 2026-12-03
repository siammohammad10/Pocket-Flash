// A software stand-in for the RP2040/RP2350 boot ROM's PICOBOOT interface, used only by the tests.
// It implements the parts of the WebUSB USBDevice API that the flasher uses.

const MAGIC = 0x431fd10b;

export class FakeBootrom {
  constructor({ productId = 0x0003, flashSize = 2 * 1024 * 1024 } = {}) {
    this.vendorId = 0x2e8a;
    this.productId = productId;
    this.opened = false;
    this.configuration = null;
    this.flash = new Uint8Array(flashSize).fill(0xff);
    this.pending = null; // a command waiting for its data or acknowledgement
    this.inQueue = [];
    this.commands = [];
    this.rebooted = null;
    this.exclusive = false;
    this.xip = true;
  }

  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  async selectConfiguration() {
    const ep = (n, direction) => ({ endpointNumber: n, direction, type: 'bulk', packetSize: 64 });
    this.configuration = {
      interfaces: [
        { interfaceNumber: 0, alternates: [{ interfaceClass: 0x08, endpoints: [ep(2, 'in'), ep(2, 'out')] }] }, // the drag-and-drop drive
        { interfaceNumber: 1, alternates: [{ interfaceClass: 0xff, endpoints: [ep(3, 'out'), ep(4, 'in')] }] },
      ],
    };
  }
  async claimInterface(n) {
    if (n !== 1) throw new Error('claimed the wrong interface');
  }
  async releaseInterface() {}
  async controlTransferOut(setup) {
    if (setup.request === 0x41) this.pending = null;
    return { status: 'ok' };
  }

  offset(address, size) {
    const o = address - 0x10000000;
    if (o < 0 || o + size > this.flash.length) throw new Error(`address 0x${address.toString(16)} out of range`);
    return o;
  }

  async transferOut(endpoint, data) {
    if (endpoint !== 3) throw new Error('wrong OUT endpoint');
    const bytes = new Uint8Array(data.buffer ?? data, data.byteOffset ?? 0, data.byteLength);
    if (this.pending?.waitingForData) {
      const { address, size } = this.pending;
      if (bytes.length !== size) throw new Error('data length mismatch');
      if (!this.exclusive || this.xip) throw new Error('flash written without exclusive access and EXIT_XIP');
      if (address % 256 || size % 256) throw new Error('writes must be whole pages');
      const o = this.offset(address, size);
      for (let i = 0; i < size; i++) {
        if (this.flash[o + i] !== 0xff) throw new Error('wrote over flash that was not erased');
        this.flash[o + i] = bytes[i];
      }
      this.pending = null;
      this.inQueue.push(new Uint8Array(0));
      return { status: 'ok', bytesWritten: bytes.length };
    }
    if (this.pending?.waitingForAck) {
      if (bytes.length !== 0) throw new Error('expected an empty acknowledgement');
      this.pending = null;
      return { status: 'ok', bytesWritten: 0 };
    }
    if (bytes.length !== 32) throw new Error('commands are 32 bytes');
    const v = new DataView(bytes.buffer, bytes.byteOffset, 32);
    if (v.getUint32(0, true) !== MAGIC) throw new Error('bad magic');
    const id = v.getUint8(8);
    const argSize = v.getUint8(9);
    const length = v.getUint32(12, true);
    const arg = i => v.getUint32(16 + i * 4, true);
    this.commands.push(id);

    switch (id) {
      case 0x01:
        if (argSize !== 1) throw new Error('EXCLUSIVE_ACCESS takes 1 byte');
        this.exclusive = v.getUint8(16) !== 0;
        this.inQueue.push(new Uint8Array(0));
        break;
      case 0x06:
        this.xip = false;
        this.inQueue.push(new Uint8Array(0));
        break;
      case 0x03: {
        const address = arg(0);
        const size = arg(1);
        if (address % 4096 || size % 4096) throw new Error('erase must be whole sectors');
        this.flash.fill(0xff, this.offset(address, size), this.offset(address, size) + size);
        this.inQueue.push(new Uint8Array(0));
        break;
      }
      case 0x05:
        if (length !== arg(1)) throw new Error('WRITE transfer length must match size');
        this.pending = { waitingForData: true, address: arg(0), size: arg(1) };
        break;
      case 0x84: {
        const o = this.offset(arg(0), arg(1));
        this.inQueue.push(this.flash.slice(o, o + arg(1)));
        this.pending = { waitingForAck: true };
        break;
      }
      case 0x02:
        if (this.productId !== 0x0003) throw new Error('REBOOT is RP2040 only');
        this.rebooted = { pc: arg(0), sp: arg(1), delay: arg(2) };
        this.inQueue.push(new Uint8Array(0));
        break;
      case 0x0a:
        if (this.productId !== 0x000f) throw new Error('REBOOT2 is RP2350 only');
        if (argSize !== 16) throw new Error('REBOOT2 takes 16 bytes');
        this.rebooted = { flags: arg(0), delay: arg(1) };
        this.inQueue.push(new Uint8Array(0));
        break;
      default:
        throw new Error(`unexpected command 0x${id.toString(16)}`);
    }
    return { status: 'ok', bytesWritten: 32 };
  }

  async transferIn(endpoint) {
    if (endpoint !== 4) throw new Error('wrong IN endpoint');
    const next = this.inQueue.shift();
    if (!next) throw new Error('nothing to read');
    return { status: 'ok', data: new DataView(next.buffer, next.byteOffset, next.byteLength) };
  }
}
