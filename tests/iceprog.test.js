import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flashIce40, isIce40Bitstream } from '../web/js/flash/iceprog.js';
import { BOARDS } from '../web/js/boards.js';
import { FakeIce40Board } from './models/fake-ice40.js';

const icebreaker = BOARDS.find(b => b.id === 'icebreaker');

// Shaped like icepack's output: a comment block, the sync word, then configuration data.
function bitstream(size = 104090) {
  const b = new Uint8Array(size);
  for (let i = 0; i < size; i++) b[i] = (i * 31 + (i >> 8)) & 0xff;
  b.set([0xff, 0x00, 0x00, 0xff, 0x7e, 0xaa, 0x99, 0x7e], 0);
  return b;
}

test('recognises iCE40 bitstreams', () => {
  assert.equal(isIce40Bitstream(bitstream()), true);
  assert.equal(isIce40Bitstream(new Uint8Array(1000)), false);
});

test('erases, writes and checks the flash, then the FPGA configures from it', async () => {
  const board = new FakeIce40Board();
  const image = bitstream();
  const progress = [];
  await flashIce40(board, image, icebreaker, { onProgress: p => progress.push(p) });
  assert.deepEqual(Buffer.from(board.flash.data.subarray(0, image.length)), Buffer.from(image));
  assert.equal(board.cdone, true);
  assert.equal(board.spiHz, 6e6, 'SPI at 6 MHz, like iceprog');
  assert.deepEqual(board.problems, [], 'never talked to the flash while the FPGA was running');
  assert.deepEqual(board.flash.log, []);
  assert.equal(progress.at(-1), 1);
});

test('refuses files that are not bitstreams', async () => {
  await assert.rejects(flashIce40(new FakeIce40Board(), new Uint8Array(5000), icebreaker), /isn't an iCE40 bitstream/);
});

test('says so when no flash chip answers', async () => {
  await assert.rejects(flashIce40(new FakeIce40Board({ noFlash: true }), bitstream(), icebreaker), /flash chip didn't answer/);
});

test('says so when the FTDI chip is not in MPSSE mode', async () => {
  await assert.rejects(flashIce40(new FakeIce40Board({ mpsse: false }), bitstream(), icebreaker), /didn't switch to SPI mode/);
});

test('catches a bad byte when reading back', async () => {
  const board = new FakeIce40Board({ stuckAt: 0x1235 });
  const image = bitstream();
  image[0x1235] |= 1;
  await assert.rejects(flashIce40(board, image, icebreaker), /Check failed at 0x1235/);
});

test('reports an FPGA that does not configure', async () => {
  await assert.rejects(flashIce40(new FakeIce40Board({ fpgaRejects: true }), bitstream(), icebreaker), /CDONE stayed low/);
});

test('refuses a bitstream bigger than the flash', async () => {
  const small = { ...icebreaker, flashSize: 65536 };
  await assert.rejects(flashIce40(new FakeIce40Board({ flashSize: 65536 }), bitstream(70000), small), /more than the board's/);
});
