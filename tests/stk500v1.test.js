import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flashStk500v1, FlashError } from '../web/js/flash/stk500v1.js';
import { BOARDS } from '../web/js/boards.js';
import { FakeOptiboot } from './models/fake-optiboot.js';

const uno = BOARDS.find(b => b.id === 'uno');

function program(size) {
  return Uint8Array.from({ length: size }, (_, i) => (i * 7 + 3) & 0xff);
}

test('flashes and verifies a program on an Uno', async () => {
  const board = new FakeOptiboot();
  const image = program(1000);
  const progress = [];
  await flashStk500v1(board, image, uno, { onProgress: p => progress.push(p) });
  assert.deepEqual([...board.flash.subarray(0, 1000)], [...image]);
  assert.equal(board.flash[1000], 0xff, 'the rest of the last page is padded with 0xFF');
  assert.equal(progress.at(-1), 1);
  assert.equal(board.progMode, false, 'left programming mode');
});

test('keeps trying to sync while the bootloader starts up', async () => {
  const board = new FakeOptiboot({ dropFirstSyncs: 3 });
  await flashStk500v1(board, program(200), uno);
  assert.equal(board.flash[199], program(200)[199]);
});

test('ignores extra answers to syncs sent while the bootloader was starting', async () => {
  // Several GET_SYNCs pile up while Optiboot blinks the LED, and it answers every one of them
  const board = new FakeOptiboot({ startupMs: 650 });
  const image = new Uint8Array(1000).map((_, i) => (i * 7) & 0xff);
  await flashStk500v1(board, image, BOARDS.find(b => b.id === 'uno'));
  assert.deepEqual(board.flash.subarray(0, 1000), image);
});

test('refuses a chip with the wrong signature', async () => {
  const board = new FakeOptiboot({ signature: [0x1e, 0x98, 0x01] }); // ATmega2560
  await assert.rejects(flashStk500v1(board, program(10), uno), /signature/);
});

test('refuses a program that is too big', async () => {
  const board = new FakeOptiboot();
  await assert.rejects(flashStk500v1(board, program(uno.maxSize + 1), uno), /room for/);
});

test('reports a byte that did not write correctly', async () => {
  const board = new FakeOptiboot({ corruptAt: 300 });
  await assert.rejects(flashStk500v1(board, program(512), uno), /Check failed at address 0x12c/);
});

test('explains when the bootloader never answers', async () => {
  const board = new FakeOptiboot({ dropFirstSyncs: 100 });
  await assert.rejects(flashStk500v1(board, program(10), uno), FlashError);
});
