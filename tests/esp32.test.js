import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { flashEsp32, slipEncode, checksum } from '../web/js/flash/esp32.js';
import { md5 } from '../web/js/flash/md5.js';
import { BOARDS } from '../web/js/boards.js';
import { FakeEsp32 } from './models/fake-esp32.js';

const esp32 = BOARDS.find(b => b.id === 'esp32');
const esp32s3 = BOARDS.find(b => b.id === 'esp32s3');
const esp32c3 = BOARDS.find(b => b.id === 'esp32c3');

test('MD5 matches Node for many lengths', () => {
  for (const n of [0, 1, 55, 56, 63, 64, 65, 1000, 4096, 100003]) {
    const data = randomBytes(n);
    assert.equal(md5(data), createHash('md5').update(data).digest('hex'), `length ${n}`);
  }
});

test('SLIP escapes the delimiter and the escape byte', () => {
  assert.deepEqual([...slipEncode(Uint8Array.of(1, 0xc0, 2, 0xdb, 3))], [0xc0, 1, 0xdb, 0xdc, 2, 0xdb, 0xdd, 3, 0xc0]);
});

test('block checksum is XOR seeded with 0xEF', () => {
  assert.equal(checksum(Uint8Array.of(0x01, 0x02)), 0xef ^ 0x01 ^ 0x02);
});

// A merged image like arduino-esp32 makes: bootloader at 0x1000, app at 0x10000.
function mergedImage() {
  const image = new Uint8Array(0x10000 + 200000).fill(0xff);
  image.set(randomBytes(20000), 0x1000);
  image.set(randomBytes(200000), 0x10000);
  return image;
}

test('flashes an ESP32 through the ROM loader and checks it with MD5', async () => {
  const chip = new FakeEsp32();
  const image = mergedImage();
  const progress = [];
  await flashEsp32(chip, image, esp32, { onProgress: p => progress.push(p) });
  assert.deepEqual(Buffer.from(chip.flash.subarray(0, image.length)), Buffer.from(image));
  assert.equal(chip.baud, 460800, 'switched to a faster baud rate');
  assert.equal(chip.booted, true, 'restarted into the program afterwards');
  assert.equal(progress.at(-1), 1);
});

test('stays at 115200 when the connection cannot change baud', async () => {
  const chip = new FakeEsp32({ withBaudChange: false });
  await flashEsp32(chip, mergedImage(), esp32);
  assert.equal(chip.commands.includes(0x0f), false);
});

test('refuses an ESP32-S3 when the ESP32 is selected', async () => {
  const chip = new FakeEsp32({ magic: 0x9 });
  await assert.rejects(flashEsp32(chip, mergedImage(), esp32), /ESP32-S3/);
});

test('refuses an image bigger than the flash', async () => {
  const chip = new FakeEsp32();
  await assert.rejects(flashEsp32(chip, new Uint8Array(5 * 1024 * 1024), esp32), /doesn't fit/);
});

test('flashes an ESP32-S3 through its own USB port, turning off the watchdogs first', async () => {
  const chip = new FakeEsp32({ chip: 'ESP32-S3', port: 'usb-jtag' });
  const image = mergedImage();
  const lines = [];
  await flashEsp32(chip, image, esp32s3, { log: l => lines.push(l) });
  assert.deepEqual(Buffer.from(chip.flash.subarray(0, image.length)), Buffer.from(image));
  assert.equal(chip.commands.includes(0x0f), false, 'no baud change over USB');
  assert.ok(lines.some(l => /watchdogs/.test(l)));
  assert.equal(chip.booted, true);
});

test('the model really resets an S3 mid-write when the watchdogs are left on', async () => {
  const chip = new FakeEsp32({ chip: 'ESP32-S3', port: 'usb-jtag' });
  const { EspRom, usbJtagReset, deflate } = await import('../web/js/flash/esp32.js');
  await usbJtagReset(chip);
  const rom = new EspRom(chip);
  await rom.sync();
  await rom.spiAttach();
  await rom.spiSetParams(4 * 1024 * 1024);
  const compressed = await deflate(new Uint8Array(randomBytes(100000)));
  await rom.deflBegin(100000, compressed.length, 0x10000, { encryptFlag: true });
  await assert.rejects(
    (async () => {
      for (let i = 0; i * 0x400 < compressed.length; i++) await rom.deflData(compressed.subarray(i * 0x400, (i + 1) * 0x400), i);
    })(),
    /timed out|Timeout/i,
  );
});

test('flashes an ESP32-C3 through a USB-serial chip, with the five-word begin and no watchdog changes', async () => {
  const chip = new FakeEsp32({ chip: 'ESP32-C3' });
  const image = mergedImage();
  await flashEsp32(chip, image, esp32c3);
  assert.deepEqual(Buffer.from(chip.flash.subarray(0, image.length)), Buffer.from(image));
  assert.equal(chip.commands.includes(0x09), false, 'no register writes');
});

test('the classic reset only works on the serial chip, the USB one only on the USB port', async () => {
  const { classicReset, usbJtagReset } = await import('../web/js/flash/esp32.js');
  const usb = new FakeEsp32({ chip: 'ESP32-C3', port: 'usb-jtag' });
  await classicReset(usb);
  assert.equal(usb.inBootloader, false);
  await usbJtagReset(usb);
  assert.equal(usb.inBootloader, true);
  const uart = new FakeEsp32({ chip: 'ESP32-C3' });
  await usbJtagReset(uart);
  assert.equal(uart.inBootloader, false);
  await classicReset(uart);
  assert.equal(uart.inBootloader, true);
});

test('holds IO0 low for longer on a board that comes out of reset slowly', async () => {
  const chip = new FakeEsp32({ enDelayMs: 300 });
  const lines = [];
  await flashEsp32(chip, mergedImage(), esp32, { log: l => lines.push(l) });
  assert.ok(lines.includes('No answer yet, trying again'));
  await new Promise(r => setTimeout(r, 350)); // this board takes 300 ms to come out of reset
  assert.equal(chip.booted, true);
});

test('names the right board when the chip is a different ESP32', async () => {
  await assert.rejects(flashEsp32(new FakeEsp32({ chip: 'ESP32-C3' }), mergedImage(), esp32), /Pick the ESP32-C3 board/);
});
