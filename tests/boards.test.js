import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOARDS, examplesFor } from '../web/js/boards.js';
import { EXAMPLES, exampleCode } from '../web/js/examples.js';

test('every board has examples, a flashing method and a monitor baud rate', () => {
  for (const b of BOARDS) {
    assert.ok(EXAMPLES[examplesFor(b)]?.length, `${b.id} has no examples`);
    assert.ok(['stk500v1', 'stk500v2', 'esp32', 'picoboot', 'iceprog', 'msp430bsl'].includes(b.method), `${b.id} has an unknown method`);
    assert.ok(b.monitorBaud > 0, `${b.id} has no monitor baud rate`);
    assert.ok(b.fileTypes.length, `${b.id} takes no files`);
  }
});

test('examples have unique names and no stray template escapes', () => {
  for (const [kind, list] of Object.entries(EXAMPLES)) {
    assert.equal(new Set(list.map(e => e.name)).size, list.length, `${kind} has two examples with the same name`);
    for (const e of list) assert.ok(!e.code.includes('${'), `${kind} / ${e.name}`);
  }
});

test('C string literals in examples keep their \\n escapes', () => {
  for (const list of Object.values(EXAMPLES)) {
    for (const e of list) {
      for (const line of e.code.split('\n')) {
        const quotes = (line.match(/(?<!')"(?!')/g) || []).length;
        assert.equal(quotes % 2, 0, `unbalanced quotes in ${e.name}: ${line}`);
      }
    }
  }
});

test('every example fills in for every board that offers it', () => {
  for (const b of BOARDS) {
    for (const e of EXAMPLES[examplesFor(b)]) {
      const code = exampleCode(e, b);
      assert.ok(!/\{\{/.test(code), `${b.id} / ${e.name} has an unfilled pin`);
    }
  }
});

test('the server builds for every board', async () => {
  const { TARGETS } = await import('../server/server.js');
  for (const b of BOARDS) if (b.fqbn) assert.equal(TARGETS[b.id].fqbn, b.fqbn, `${b.id} builds with a different fqbn`);
});
