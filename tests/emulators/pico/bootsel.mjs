// Boots the flashed program with the WebUSB-shaped host, then asks it to restart into BOOTSEL with
// PocketFlash's requestBootsel, and checks the program hands over to the boot ROM's USB boot.
import fs from 'node:fs';
import { createPico } from './pico-emu.mjs';
import { requestBootsel, resetInterfaceOf, chipOf } from '../../../web/js/flash/picoboot.js';
const flash = new Uint8Array(fs.readFileSync(process.argv[2]));
const pico = createPico({ flash, host: 'webusb' });
pico.sim.execute();
const device = await pico.usb.connected;
console.log(`running program: USB ${device.vendorId.toString(16)}:${device.productId.toString(16).padStart(4, '0')}, BOOTSEL mode: ${!!chipOf(device)}`);
for (const i of device.configuration.interfaces) { const a = i.alternates[0]; console.log('  interface', i.interfaceNumber, `class ${a.interfaceClass.toString(16)}/${a.interfaceSubclass}/${a.interfaceProtocol}`); }
console.log('reset interface:', resetInterfaceOf(device));
// a Pico that reboots right away never acknowledges the request; in Chrome that shows up as a disconnect,
// which requestBootsel ignores. So wait for the reboot rather than the request.
requestBootsel(device).then(asked => console.log('requestBootsel returned', asked));
const reboot = await Promise.race([pico.rebootedPromise, new Promise(r => setTimeout(() => r(null), 8000))]);
console.log(reboot ? `rebooted by the watchdog; scratch4 = 0x${reboot.scratch[4].toString(16)} (0xb007c0d3 means "start the boot ROM's USB boot", BOOTSEL)` : 'no reboot');
process.exit(0);
