import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleBuild, cleanLog, allowed, TARGETS } from '../server/server.js';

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
