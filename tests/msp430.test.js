import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc16, packet, flashMsp430, checkSegments } from '../web/js/flash/msp430bsl.js';
import { BOARDS } from '../web/js/boards.js';
import { FakeMsp430 } from './models/fake-msp430.js';

const fr6989 = BOARDS.find(b => b.id === 'msp430fr6989');
const fast = { eraseWaitMs: 400 };

// A small program the way msp430-gcc lays one out: code in FRAM and the reset vector at 0xFFFE.
function program() {
  const code = Uint8Array.from({ length: 700 }, (_, i) => (i * 13 + 7) & 0xff);
  return [
    { at: 0x4400, data: code },
    { at: 0xfffe, data: Uint8Array.of(0x00, 0x44) },
  ];
}

test('CRC-16-CCITT matches the standard check value', () => {
  assert.equal(crc16(new TextEncoder().encode('123456789')), 0x29b1);
});

test('builds packets the way SLAU550 shows', () => {
  // TX BSL version: 80 01 00 19 then the CRC of 0x19, low byte first
  const p = packet([0x19]);
  assert.deepEqual([...p.subarray(0, 4)], [0x80, 0x01, 0x00, 0x19]);
  assert.equal(p[4] | (p[5] << 8), crc16([0x19]));
});

test('enters the BSL, unlocks it by erasing, writes the program, checks it and restarts', async () => {
  const chip = new FakeMsp430();
  const segments = program();
  const lines = [];
  await flashMsp430(chip, segments, fr6989, { ...fast, log: l => lines.push(l) });
  for (const { at, data } of segments) data.forEach((b, i) => assert.equal(chip.read(at + i), b));
  assert.equal(chip.read(0x4400 + 700), 0xff, 'the old program past the new one was erased');
  assert.ok(chip.log.includes('mass erase from a wrong password'));
  assert.equal(chip.running, true, 'restarted into the program');
  assert.ok(lines.some(l => /Bootloader version/.test(l)));
});

test('explains the wiring when the bootloader never answers', async () => {
  await assert.rejects(flashMsp430(new FakeMsp430({ answers: false }), program(), fr6989, fast), /Check the wiring/);
});

test('refuses to write the security signatures, which could lock the chip', () => {
  assert.throws(() => checkSegments([{ at: 0xff80, data: Uint8Array.of(0xaa, 0x55, 0, 0) }], fr6989), /lock the chip/);
  assert.doesNotThrow(() => checkSegments([{ at: 0xff80, data: new Uint8Array(16).fill(0xff) }], fr6989));
});

test('refuses addresses outside the chip', () => {
  assert.throws(() => checkSegments([{ at: 0x2000, data: new Uint8Array(4) }], fr6989), /outside/);
});

test('catches a write the chip did not keep', async () => {
  const chip = new FakeMsp430();
  const real = chip.handle.bind(chip);
  chip.handle = core => {
    if (core[0] === 0x10 && core[1] === 0x00 && core[2] === 0x44) core[10] ^= 0xff; // corrupt one byte of the first block
    real(core);
  };
  await assert.rejects(flashMsp430(chip, program(), fr6989, fast), /Check failed for 0x4400/);
});
