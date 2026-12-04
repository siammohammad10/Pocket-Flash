import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleBuild, cleanLog, allowed, TARGETS, mergeImage, trimErased } from '../server/server.js';

test('knows every board the app offers', async () => {
  const { BOARDS } = await import('../web/js/boards.js');
  for (const b of BOARDS) assert.ok(TARGETS[b.id], `server has no target for ${b.id}`);
});

test('refuses requests it cannot build', async () => {
  assert.equal((await handleBuild('not json'))[0], 400);
  assert.match((await handleBuild(JSON.stringify({ board: 'zx81', code: 'x' })))[1].error, /Unknown board/);
  assert.match((await handleBuild(JSON.stringify({ board: 'uno', code: '   ' })))[1].error, /no code/);
  assert.equal((await handleBuild(JSON.stringify({ board: 'uno', code: 'x'.repeat(300 * 1024) })))[0], 413);
});

test('hides server paths in compiler output', () => {
  const log = '/tmp/pf-abc/sketch/sketch.ino:3:5: error: x\nIn /tmp/pf-abc/sketch';
  assert.equal(cleanLog(log, [['/tmp/pf-abc/sketch/', ''], ['/tmp/pf-abc/sketch', 'sketch']]), 'sketch.ino:3:5: error: x\nIn sketch');
});

test('limits builds per address', () => {
  const t = 1_000_000;
  for (let i = 0; i < 12; i++) assert.equal(allowed('1.2.3.4', t + i), true);
  assert.equal(allowed('1.2.3.4', t + 20), false);
  assert.equal(allowed('5.6.7.8', t + 20), true, 'other addresses are not affected');
  assert.equal(allowed('1.2.3.4', t + 61_000), true, 'the limit resets after a minute');
});

test('lays out ESP32 pieces at their flash addresses', () => {
  const image = mergeImage([
    [Buffer.from([1, 2]), 0x1000],
    [Buffer.from([3]), 0x8000],
    [Buffer.from([4, 5, 6]), 0x10000],
  ]);
  assert.equal(image.length, 0x10003);
  assert.deepEqual([image[0], image[0x1000], image[0x1001], image[0x1002], image[0x8000], image[0x10002]], [0xff, 1, 2, 0xff, 3, 6]);
});

test('trims erased padding from a merged image', () => {
  const padded = Buffer.concat([Buffer.from([1, 2, 3, 4, 5]), Buffer.alloc(4096, 0xff)]);
  assert.equal(trimErased(padded).length, 8);
  assert.equal(trimErased(Buffer.from([1, 2, 3, 4])).length, 4);
});

test('builds once from the command line, for builds on GitHub', async () => {
  const { spawnSync } = await import('node:child_process');
  const script = new URL('../server/server.js', import.meta.url).pathname;
  const unknown = spawnSync(process.execPath, [script, '--build', 'zx81'], { input: 'void setup() {}' });
  assert.deepEqual(JSON.parse(unknown.stdout), {
    ok: false,
    error: `Unknown board "zx81". Known boards: ${Object.keys(TARGETS).join(', ')}.`,
  });
  const empty = spawnSync(process.execPath, [script, '--build', 'uno'], { input: '  ' });
  assert.equal(JSON.parse(empty.stdout).error, 'There is no code to build.');
});
