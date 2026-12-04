import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseUf2, toPages, sectorRanges, FAMILY, Uf2Error } from '../web/js/flash/uf2.js';
import { makeUf2 } from './models/uf2-builder.js';

const image = Uint8Array.from({ length: 1000 }, (_, i) => i & 0xff);

test('parses blocks and their family', () => {
  const { blocks, families } = parseUf2(makeUf2(image));
  assert.equal(blocks.length, 4);
  assert.equal(blocks[1].address, 0x10000100);
  assert.deepEqual(families, [FAMILY.RP2040]);
});

test('turns blocks into whole 256-byte pages padded with 0xFF', () => {
  const pages = toPages(parseUf2(makeUf2(image)).blocks, { family: FAMILY.RP2040 });
  assert.equal(pages.size, 4);
  const last = pages.get(0x10000300);
  assert.equal(last[1000 - 0x300 - 1], (999) & 0xff);
  assert.equal(last[255], 0xff);
});

test('handles blocks that do not line up with pages', () => {
  const pages = toPages(parseUf2(makeUf2(image, { payload: 476 })).blocks);
  const all = [...pages.values()].flatMap(p => [...p]);
  assert.deepEqual(all.slice(0, 1000), [...image]);
});

test('skips blocks for another family', () => {
  const extra = [{ address: 0x10ffff00, data: new Uint8Array(256), family: FAMILY.ABSOLUTE }];
  const uf2 = makeUf2(image, { family: FAMILY.RP2350_ARM_S, extraBlocks: extra });
  const pages = toPages(parseUf2(uf2).blocks, { family: FAMILY.RP2350_ARM_S });
  assert.equal(pages.has(0x10ffff00), false);
});

test('merges sectors to erase into ranges', () => {
  assert.deepEqual(sectorRanges([0x10000000, 0x10000100, 0x10001000, 0x10003000]), [
    { address: 0x10000000, size: 0x2000 },
    { address: 0x10003000, size: 0x1000 },
  ]);
});

test('rejects files that are not UF2', () => {
  assert.throws(() => parseUf2(new Uint8Array(100)), Uf2Error);
  assert.throws(() => parseUf2(new Uint8Array(512)), /doesn't look like UF2/);
});
