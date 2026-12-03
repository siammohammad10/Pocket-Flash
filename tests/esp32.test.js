import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { flashEsp32, slipEncode, checksum } from '../web/js/flash/esp32.js';
import { md5 } from '../web/js/flash/md5.js';
import { BOARDS } from '../web/js/boards.js';
import { FakeEsp32 } from './fake-esp32.js';

const esp32 = BOARDS.find(b => b.id === 'esp32');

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
