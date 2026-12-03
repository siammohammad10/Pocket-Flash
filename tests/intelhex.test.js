import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIntelHex, HexError } from '../web/js/flash/intelhex.js';

// Builds a valid record so tests don't depend on hand-computed checksums.
function record(type, address, data = []) {
  const bytes = [data.length, (address >> 8) & 0xff, address & 0xff, type, ...data];
  const sum = (0x100 - (bytes.reduce((a, b) => a + b, 0) & 0xff)) & 0xff;
  return ':' + [...bytes, sum].map(b => b.toString(16).toUpperCase().padStart(2, '0')).join('');
}

test('parses data records into one image', () => {
  const text = [record(0, 0, [1, 2, 3, 4]), record(0, 6, [9]), ':00000001FF'].join('\n');
  const { data, size } = parseIntelHex(text);
  assert.equal(size, 7);
  assert.deepEqual([...data], [1, 2, 3, 4, 0xff, 0xff, 9]);
});

test('parses a real line from an Arduino build', () => {
  // The first line of a compiled Blink sketch: the reset vector jumps.
  const text = ':100000000C945C000C946E000C946E000C946E00CA\n:00000001FF\n';
  const { data } = parseIntelHex(text);
  assert.deepEqual([...data.slice(0, 4)], [0x0c, 0x94, 0x5c, 0x00]);
});

test('handles extended linear addresses', () => {
  const text = [record(4, 0, [0x00, 0x01]), record(0, 0x10, [0xaa]), ':00000001FF'].join('\n');
  const { data, size } = parseIntelHex(text);
  assert.equal(size, 0x10011);
  assert.equal(data[0x10010], 0xaa);
});

test('rejects a bad checksum', () => {
  assert.throws(() => parseIntelHex(':0400000001020304F1\n:00000001FF'), HexError);
});

test('rejects a file without the end record', () => {
  assert.throws(() => parseIntelHex(record(0, 0, [1])), /end-of-file/);
});

test('rejects data past the end of flash', () => {
  assert.throws(() => parseIntelHex([record(0, 0x7ff0, new Array(32).fill(0)), ':00000001FF'].join('\n'), { maxSize: 0x8000 }), /past the end/);
});

test('lists the ranges a file fills, merging ones that touch', async () => {
  const { parseIntelHex } = await import('../web/js/flash/intelhex.js');
  const rec = (addr, bytes, type = 0) => {
    const b = [bytes.length, addr >> 8, addr & 0xff, type, ...bytes];
    const sum = (-b.reduce((a, c) => a + c, 0)) & 0xff;
    return ':' + [...b, sum].map(x => x.toString(16).padStart(2, '0')).join('').toUpperCase();
  };
  const text = [rec(0x4402, [3, 4]), rec(0x4400, [1, 2]), rec(0xfffe, [0x00, 0x44]), rec(0, [0x00, 0x01], 4), rec(0x0002, [9]), ':00000001FF'].join('\n');
  const { segments } = parseIntelHex(text, { maxSize: 0x30000 });
  assert.deepEqual(segments.map(s => [s.at, [...s.data]]), [[0x4400, [1, 2, 3, 4]], [0xfffe, [0x00, 0x44]], [0x10002, [9]]]);
});
