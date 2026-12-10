// Flashes an emulated Pico (real RP2040 boot ROM, BOOTSEL mode) with PocketFlash's own PICOBOOT code,
// checks the emulated flash chip against the UF2, then boots the result and reads its USB serial output.
import fs from 'node:fs';
import { createPico } from './pico-emu.mjs';
import { Picoboot, flashUf2, chipOf } from '../../../web/js/flash/picoboot.js';

const uf2 = new Uint8Array(fs.readFileSync(process.argv[2]));
const pico = createPico();
const t0 = Date.now();
const at = () => `[${((Date.now() - t0) / 1000).toFixed(2)} s]`;
pico.sim.execute();
const device = await pico.usb.connected;
console.log(at(), `USB device ${device.vendorId.toString(16)}:${device.productId.toString(16).padStart(4, '0')}, ${chipOf(device)} in BOOTSEL mode`);
const pb = new Picoboot(device);
await pb.open();
await flashUf2(pb, uf2, { log: m => console.log(at(), m) });
const reboot = await Promise.race([pico.rebootedPromise, new Promise(r => setTimeout(() => r(null), 5000))]);
console.log(at(), reboot ? `the boot ROM rebooted the chip (watchdog, scratch4 ${reboot.scratch[4].toString(16)})` : 'no reboot seen');

let pages = 0, bad = 0;
for (let o = 0; o < uf2.length; o += 512) {
  const v = new DataView(uf2.buffer, o, 512);
  if (v.getUint32(0, true) !== 0x0a324655) continue;
  const addr = v.getUint32(12, true), size = v.getUint32(16, true);
  if (addr < 0x10000000 || addr >= 0x11000000) continue;
  pages++;
  for (let i = 0; i < size; i++) if (pico.mcu.flash[addr - 0x10000000 + i] !== uf2[o + 32 + i]) { bad++; break; }
}
console.log(`${pages} UF2 pages, ${bad} differ from the emulated flash chip;`, pico.chip.log.filter(l => l.startsWith('erase')).length, 'sector erases,', pico.chip.log.filter(l => l.startsWith('program')).length, 'page programs');

// boot what was written
const flash = pico.mcu.flash.slice(0, 2 * 1024 * 1024);
fs.writeFileSync('flashed.bin', flash);
pico.sim.stop();
const run = createPico({ flash });
let text = '';
run.cdc.onSerialData = b => (text += new TextDecoder().decode(b));
run.cdc.onDeviceConnected = () => console.log(at(), 'the program came up as a USB serial device');
run.sim.execute();
await new Promise(r => setTimeout(r, Number(process.env.RUN_MS || 15000)));
run.sim.stop();
console.log(`--- what it printed (${(run.sim.clock.nanos / 1e9).toFixed(2)} s of emulated time) ---\n${text.trim()}`);
process.exit(0);
