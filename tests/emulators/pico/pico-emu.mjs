// An emulated Raspberry Pi Pico in BOOTSEL mode, for testing PocketFlash's PICOBOOT code against the real
// RP2040 boot ROM (B1). rp2040js runs the chip; this file adds what it lacks for flashing:
//   - a SPI NOR flash chip behind the SSI, which the boot ROM's erase and program routines talk to
//   - the QSPI chip-select override (IO_QSPI SS_CTRL) the boot ROM uses around each flash command
//   - a minimal USB host that enumerates the device and offers it as a WebUSB-shaped USBDevice
import {
  Simulator,
  ConsoleLogger,
  LogLevel,
  createSetupPacket,
  getDescriptorPacket,
  setDeviceAddressPacket,
  setDeviceConfigurationPacket,
  DescriptorType,
  DataDirection,
  SetupType,
  SetupRecipient,
  USBCDC,
} from 'rp2040js';
import { bootromB1 } from './bootrom.mjs';

/* ---------- SPI NOR flash (W25Q16-like) ---------- */
export class FlashChip {
  constructor(mem) {
    this.mem = mem;
    this.selected = false;
    this.wel = false;
    this.log = [];
  }
  select() {
    this.selected = true;
    this.bytes = [];
  }
  deselect() {
    if (!this.selected) return;
    this.selected = false;
    const [cmd] = this.bytes;
    const addr = ((this.bytes[1] << 16) | (this.bytes[2] << 8) | this.bytes[3]) >>> 0;
    const erase = { 0x20: 4096, 0x52: 32768, 0xd8: 65536 }[cmd];
    if (erase && this.wel && this.bytes.length >= 4) {
      const start = addr & ~(erase - 1);
      this.mem.fill(0xff, start, start + erase);
      this.log.push(`erase ${erase / 1024} KB at 0x${start.toString(16)}`);
    }
    if (cmd === 0x02 && this.wel && this.bytes.length > 4) {
      const data = this.bytes.slice(4);
      for (let i = 0; i < data.length; i++) {
        const a = (addr & ~0xff) | ((addr + i) & 0xff); // wraps within the 256-byte page
        this.mem[a] &= data[i]; // programming only clears bits
      }
      this.log.push(`program ${data.length} bytes at 0x${addr.toString(16)}`);
    }
    if (erase || cmd === 0x02 || cmd === 0x04 || cmd === 0x01 || cmd === 0x31) this.wel = false;
  }
  /** One byte each way. */
  transfer(mosi) {
    if (!this.selected) return 0xff;
    const i = this.bytes.length;
    this.bytes.push(mosi);
    const cmd = this.bytes[0];
    if (i === 0) {
      if (cmd === 0x06) this.wel = true;
      return 0;
    }
    switch (cmd) {
      case 0x05:
        return this.wel ? 0x02 : 0x00; // never busy
      case 0x35:
        return 0x02; // QE already set, so boot2 leaves the status register alone
      case 0x9f:
        return [0xef, 0x40, 0x15][i - 1] ?? 0;
      case 0x03:
      case 0x0b: {
        const dummy = cmd === 0x0b ? 1 : 0;
        if (i < 4 + dummy) return 0;
        const addr = ((this.bytes[1] << 16) | (this.bytes[2] << 8) | this.bytes[3]) >>> 0;
        return this.mem[(addr + i - 4 - dummy) % this.mem.length];
      }
      case 0x4b:
        return i >= 5 ? 0x11 * (i - 4) : 0;
      default:
        return 0;
    }
  }
}

/* ---------- the emulated Pico ---------- */
/**
 * With no options: a Pico with empty flash, which the boot ROM starts in BOOTSEL mode, with a PICOBOOT-capable
 * USB host. With { flash }: a Pico running that flash image (from its boot2, as rp2040js's demos start
 * programs), with rp2040js's USB serial host attached as `cdc`.
 */
export function createPico({ flash = null, host = flash ? 'cdc' : 'webusb' } = {}) {
  const sim = new Simulator();
  const mcu = sim.rp2040;
  mcu.logger = new ConsoleLogger(LogLevel.Error);
  mcu.loadBootrom(bootromB1);
  if (flash) mcu.flash.set(flash);
  const chip = new FlashChip(mcu.flash);

  // SSI: feed every DR0 byte through the flash chip, and keep what comes back in an RX FIFO
  const ssi = mcu.findPeripheral(0x18000000);
  const rx = [];
  let forced = null; // null: the SSI drives chip select; 'low' / 'high': forced by IO_QSPI
  let readSinceWrite = false;
  const ssiRead = ssi.readUint32.bind(ssi);
  const ssiWrite = ssi.writeUint32.bind(ssi);
  ssi.readUint32 = offset => {
    if (offset === 0x28) return 0x06 | (rx.length ? 0x08 : 0); // SR: TX not full, TX empty, RX not empty
    if (offset === 0x24) return rx.length; // RXFLR
    if (offset === 0x20) return 0; // TXFLR
    if (offset === 0x60) {
      readSinceWrite = true;
      return rx.length ? rx.shift() : 0;
    }
    return ssiRead(offset);
  };
  ssi.writeUint32 = (offset, value) => {
    if (offset === 0x60) {
      if (forced === null) {
        // SSI-driven chip select (boot2): a write after reading back starts a new command
        if (!chip.selected || readSinceWrite) {
          chip.deselect();
          chip.select();
        }
      }
      readSinceWrite = false;
      rx.push(chip.transfer(value & 0xff));
      return;
    }
    if (offset === 0x08 && !(value & 1)) {
      // SSI disabled: ends any SSI-driven command, and clears the FIFOs
      if (forced === null) chip.deselect();
      rx.length = 0;
    }
    ssiWrite(offset, value);
  };

  // VREG_AND_CHIP_RESET reads as 0xFFFFFFFF in rp2040js, which looks like the debugger's "rescue" flag,
  // so the boot ROM halts. Give it real reset values: all zero is fine for what the boot ROM checks.
  const vreg = new Map();
  mcu.peripherals[(0x40064000 >>> 14) << 2] = {
    readUint32: offset => vreg.get(offset) ?? 0,
    writeUint32Atomic(offset, value, atomic) {
      const old = vreg.get(offset) ?? 0;
      vreg.set(offset, [value, old ^ value, old | value, old & ~value][atomic] >>> 0);
    },
  };

  // IO_QSPI: only SS_CTRL's output override matters, which the boot ROM uses to drive chip select
  const regs = new Map();
  mcu.peripherals[(0x40018000 >>> 14) << 2] = {
    readUint32: offset => regs.get(offset) ?? 0,
    writeUint32Atomic(offset, value, atomic) {
      const old = regs.get(offset) ?? 0;
      const v = [value, old ^ value, old | value, old & ~value][atomic] >>> 0;
      regs.set(offset, v);
      if (offset === 0x0c) {
        const over = (v >> 8) & 3;
        if (over === 2 && forced !== 'low') {
          forced = 'low';
          chip.select();
        } else if (over === 3 && forced !== 'high') {
          forced = 'high';
          chip.deselect();
        } else if (over < 2 && forced !== null) {
          forced = null;
          chip.deselect();
        }
      }
    },
  };

  doubleBuffering(mcu);

  // rp2040js only logs a watchdog trigger (and then refires it forever). The boot ROM's REBOOT command
  // works through the watchdog, so a trigger here means the Pico rebooted: note it and stop the CPU.
  const pico = { sim, mcu, chip, usb: host === 'webusb' ? new UsbHost(mcu.usbCtrl) : null, rebooted: null };
  if (host === 'cdc') pico.cdc = new USBCDC(mcu.usbCtrl);
  if (flash) mcu.core.PC = 0x10000000;
  pico.rebootedPromise = new Promise(r => (pico.onReboot = r));
  const watchdog = mcu.findPeripheral(0x40058000);
  watchdog.onWatchdogTrigger = () => {
    watchdog.alarm.enable = false;
    watchdog.timer.enable = false;
    pico.rebooted = { scratch: [...watchdog.scratchData], reason: watchdog.reason };
    sim.stop();
    pico.onReboot(pico.rebooted);
  };
  return pico;
}

/* ---------- double-buffered endpoints ----------
   The boot ROM double-buffers its bulk endpoints. rp2040js only moves buffer 0 and always answers 0 for
   BUFF_CPU_SHOULD_HANDLE, so for double-buffered endpoints this does the buffer handling instead: each half
   the CPU makes available is announced to the host on its own, filled or sent on its own, and reported in
   BUFF_CPU_SHOULD_HANDLE. */
function doubleBuffering(mcu) {
  const u = mcu.usbCtrl;
  const view = mcu.usbDPRAMView;
  let shouldHandle = 0;
  // per OUT endpoint: which halves are armed (and their lengths), and which half the hardware fills next;
  // the hardware alternates strictly, starting with half 0
  const outState = new Map();
  const stateOf = ep => outState.get(ep) ?? (outState.set(ep, { armed: [null, null], next: 0 }), outState.get(ep));
  const isDouble = (ep, out) => ep > 0 && !!(u.readEndpointControlReg(ep, out) & (1 << 30));
  const bufctl = (ep, out) => 0x80 + ep * 8 + (out ? 4 : 0);
  // The hardware shows the CPU one finished buffer at a time: the next one is flagged only after the CPU
  // clears the endpoint's BUFF_STATUS bit. So completions on an endpoint wait their turn here.
  const chains = new Map();
  const inTurn = (bit, fn) => {
    const prev = chains.get(bit) ?? Promise.resolve();
    const next = prev.then(async () => {
      while (u.buffStatus & bit) await new Promise(r => setTimeout(r, 0));
      fn();
    });
    chains.set(bit, next);
  };

  const dpramUpdated = u.DPRAMUpdated.bind(u);
  u.DPRAMUpdated = (offset, value) => {
    if (offset < 0x88 || offset >= 0x100) return dpramUpdated(offset, value);
    const ep = (offset - 0x80) >> 3;
    const out = !!(offset & 4);
    if (!isDouble(ep, out)) return dpramUpdated(offset, value);
    let v = value >>> 0;
    const halves = [];
    for (const half of [0, 1]) {
      const shift = half * 16;
      if ((v >>> shift) & 0x400) {
        halves.push({ half, len: (v >>> shift) & 0x3ff });
        v = (v & ~(0x400 << shift)) >>> 0; // the hardware clears AVAILABLE once it takes the buffer
      }
    }
    view.setUint32(offset, v, true);
    if (process.env.TRACE) console.log(`    [hw] write ep${ep}${out ? 'out' : 'in'} ${value.toString(16)} -> halves ${JSON.stringify(halves)}`);
    for (const { half, len } of halves) {
      if (out) {
        const st = stateOf(ep);
        const already = st.armed[half] !== null;
        st.armed[half] = len;
        if (!already) u.onEndpointRead?.(ep, len); // arming an armed half again is still one free buffer
      } else {
        const base = u.getEndpointBufferOffset(ep, false) + half * 64;
        const data = mcu.usbDPRAM.slice(base, base + len);
        const shift = half * 16;
        const bit = 1 << (ep * 2);
        inTurn(bit, () => {
          view.setUint32(offset, (view.getUint32(offset, true) & ~(0x8000 << shift)) >>> 0, true); // FULL cleared: sent
          shouldHandle = half ? shouldHandle | bit : shouldHandle & ~bit;
          u.indicateBufferReady(ep, false);
          u.onEndpointWrite?.(ep, data);
        });
      }
    }
  };

  const endpointReadDone = u.endpointReadDone.bind(u);
  u.endpointReadDone = (ep, buffer, delay) => {
    if (!isDouble(ep, true)) return endpointReadDone(ep, buffer, delay);
    const st = stateOf(ep);
    if (st.armed[st.next] === null) throw new Error(`endpoint ${ep}: half ${st.next} isn't armed`);
    const arm = { half: st.next, len: st.armed[st.next] };
    st.armed[st.next] = null;
    st.next ^= 1;
    const n = Math.min(buffer.length, arm.len);
    const bit = 1 << (ep * 2 + 1);
    inTurn(bit, () => {
      mcu.usbDPRAM.set(buffer.subarray(0, n), u.getEndpointBufferOffset(ep, true) + arm.half * 64);
      const offset = bufctl(ep, true);
      const shift = arm.half * 16;
      const old = view.getUint32(offset, true);
      const halfValue = ((old >>> shift) & 0x2000) | 0x8000 | n; // keep the PID, set FULL and the length
      view.setUint32(offset, ((old & ~(0xffff << shift)) | (halfValue << shift)) >>> 0, true);
      shouldHandle = arm.half ? shouldHandle | bit : shouldHandle & ~bit;
      u.indicateBufferReady(ep, true);
    });
  };

  const readUint32 = u.readUint32.bind(u);
  u.readUint32 = offset => (offset === 0x5c ? shouldHandle : readUint32(offset));
}

/* ---------- a minimal USB host, offering the device as a WebUSB USBDevice ---------- */
const PACKET = 64;

class UsbHost {
  constructor(usb) {
    this.usb = usb;
    this.ep0 = null; // what the current control transfer is waiting for
    this.inPackets = new Map();
    this.inWaiters = new Map();
    this.outArmed = new Map();
    this.outQueue = new Map();
    this.connected = new Promise(r => (this.onConnected = r));
    this.events = [];

    usb.onUSBEnabled = () => usb.resetDevice();
    // The boot ROM resets the bus a few times while it starts; enumerate once things settle
    let settle = null;
    usb.onResetReceived = () => {
      clearTimeout(settle);
      settle = setTimeout(() => {
        if (this.enumerating) return;
        this.enumerating = true;
        this.control(setDeviceAddressPacket(1)).then(() => this.enumerate());
      }, 50);
    };
    usb.onEndpointWrite = (ep, buffer) => {
      if (ep === 0) return this.ep0?.(new Uint8Array(buffer));
      const list = this.inPackets.get(ep) ?? [];
      list.push(new Uint8Array(buffer));
      this.inPackets.set(ep, list);
      this.inWaiters.get(ep)?.();
    };
    usb.onEndpointRead = (ep, size) => {
      if (ep === 0) return; // status stages
      const queue = this.outQueue.get(ep) ?? [];
      if (queue.length) {
        const { packet, done } = queue.shift();
        usb.endpointReadDone(ep, packet);
        done();
      } else this.outArmed.set(ep, (this.outArmed.get(ep) ?? 0) + 1);
    };
  }

  /** A control transfer: sends the setup packet, then collects the IN data (if any) until a ZLP or a short packet. */
  control(setup, inLength = 0) {
    return new Promise(resolve => {
      const data = [];
      this.ep0 = buf => {
        if (!inLength) {
          this.ep0 = null;
          return resolve(null);
        }
        data.push(...buf);
        if (data.length >= inLength || buf.length < PACKET) {
          this.ep0 = null;
          resolve(Uint8Array.from(data.slice(0, inLength)));
        }
      };
      this.usb.sendSetupPacket(setup);
    });
  }

  async enumerate() {
    const dev = await this.control(getDescriptorPacket(DescriptorType.Device, 18), 18);
    const head = await this.control(getDescriptorPacket(DescriptorType.Configration, 9), 9);
    const total = head[2] | (head[3] << 8);
    const config = await this.control(getDescriptorPacket(DescriptorType.Configration, total), total);
    await this.control(setDeviceConfigurationPacket(1));
    this.device = this.makeDevice(dev, config);
    this.onConnected(this.device);
  }

  makeDevice(dev, config) {
    const interfaces = [];
    for (let i = 0; i < config.length; i += config[i]) {
      const type = config[i + 1];
      if (type === 4) {
        interfaces.push({
          interfaceNumber: config[i + 2],
          alternates: [{ interfaceClass: config[i + 5], interfaceSubclass: config[i + 6], interfaceProtocol: config[i + 7], endpoints: [] }],
        });
      }
      if (type === 5) {
        const address = config[i + 2];
        const kind = ['control', 'isochronous', 'bulk', 'interrupt'][config[i + 3] & 3];
        interfaces[interfaces.length - 1].alternates[0].endpoints.push({
          endpointNumber: address & 0xf,
          direction: address & 0x80 ? 'in' : 'out',
          type: kind,
          packetSize: config[i + 4] | (config[i + 5] << 8),
        });
      }
    }
    const host = this;
    return {
      vendorId: dev[8] | (dev[9] << 8),
      productId: dev[10] | (dev[11] << 8),
      opened: false,
      configuration: { configurationValue: 1, interfaces },
      async open() {
        this.opened = true;
      },
      async close() {
        this.opened = false;
      },
      async selectConfiguration() {},
      async claimInterface() {},
      async releaseInterface() {},
      async controlTransferOut({ requestType, recipient, request, value, index }, data) {
        if (data?.length) throw new Error('control OUT with data is not modelled');
        await host.control(
          createSetupPacket({
            dataDirection: DataDirection.HostToDevice,
            type: { standard: SetupType.Standard, class: SetupType.Class, vendor: SetupType.Vendor }[requestType],
            recipient: { device: SetupRecipient.Device, interface: SetupRecipient.Interface, endpoint: SetupRecipient.Endpoint }[recipient],
            bRequest: request,
            wValue: value,
            wIndex: index,
            wLength: 0,
          }),
        );
        return { status: 'ok', bytesWritten: 0 };
      },
      async transferOut(ep, data) {
        const bytes = new Uint8Array(data);
        const packets = [];
        for (let o = 0; o < bytes.length; o += PACKET) packets.push(bytes.slice(o, o + PACKET));
        if (!packets.length) packets.push(new Uint8Array(0));
        for (const packet of packets) {
          await new Promise(done => {
            if (host.outArmed.get(ep)) {
              host.outArmed.set(ep, host.outArmed.get(ep) - 1);
              host.usb.endpointReadDone(ep, packet);
              done();
            } else {
              const q = host.outQueue.get(ep) ?? [];
              q.push({ packet, done });
              host.outQueue.set(ep, q);
            }
          });
        }
        return { status: 'ok', bytesWritten: bytes.length };
      },
      async transferIn(ep, length) {
        const got = [];
        for (;;) {
          const list = host.inPackets.get(ep) ?? [];
          if (!list.length) {
            await new Promise(r => host.inWaiters.set(ep, r));
            continue;
          }
          const packet = list.shift();
          got.push(...packet);
          if (got.length >= length || packet.length < PACKET) break;
        }
        const out = Uint8Array.from(got);
        return { status: 'ok', data: new DataView(out.buffer) };
      },
    };
  }
}
