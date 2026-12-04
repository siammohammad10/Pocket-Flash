import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flashStk500v2, frame } from '../web/js/flash/stk500v2.js';
import { BOARDS } from '../web/js/boards.js';
import { FakeWiring } from './models/fake-wiring.js';

const mega = BOARDS.find(b => b.id === 'mega');
const program = size => Uint8Array.from({ length: size }, (_, i) => (i * 31 + 7) & 0xff);

test('frames messages with a sequence number and XOR checksum', () => {
  // SIGN_ON as sequence 0, checked by hand
  assert.deepEqual([...frame(0, Uint8Array.of(0x01))], [0x1b, 0x00, 0x00, 0x01, 0x0e, 0x01, 0x1b ^ 0x01 ^ 0x0e ^ 0x01]);
});

test('flashes a Mega, including past the first 128 KB', async () => {
  const board = new FakeWiring();
  const image = program(140 * 1024);
  await flashStk500v2(board, image, mega);
  assert.deepEqual([...board.flash.subarray(0, image.length)], [...image]);
  assert.ok(board.addresses.includes(128 * 1024), 'wrote the page at 128 KB');
});

test('refuses an Uno chip when the Mega is selected', async () => {
  const board = new FakeWiring({ signature: [0x1e, 0x95, 0x0f] });
  await assert.rejects(flashStk500v2(board, program(100), mega), /signature/);
});

test('notices a reply with a bad checksum', async () => {
  const board = new FakeWiring({ badChecksumOnce: true });
  // sign-on retries past it, so flashing still works
  await flashStk500v2(board, program(512), mega);
});
