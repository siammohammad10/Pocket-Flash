import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findPrebuilt, forgetPrebuiltIndex, fromBuildResult, BuildError } from '../web/js/build.js';
import { textHash } from '../web/js/projects.js';
import { boardById } from '../web/js/boards.js';

const uno = boardById('uno');
const code = 'void setup() {}\nvoid loop() {}\n';

function site(files) {
  const asked = [];
  const fetchImpl = async url => {
    asked.push(url);
    if (!(url in files)) return { ok: false, status: 404, json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0) };
    const body = files[url];
    return {
      ok: true,
      status: 200,
      json: async () => JSON.parse(body),
      arrayBuffer: async () => new TextEncoder().encode(body).buffer,
    };
  };
  return { fetchImpl, asked };
}

test('finds the file built ahead of time for an unchanged example', async () => {
  forgetPrebuiltIndex();
  const { fetchImpl } = site({
    'prebuilt/index.json': JSON.stringify({ boards: { uno: { [textHash(code)]: { file: 'uno/abc.hex', filename: 'sketch.ino.hex' } } } }),
    'prebuilt/uno/abc.hex': ':00000001FF\n',
  });
  const found = await findPrebuilt(uno, code, { fetchImpl });
  assert.equal(found.filename, 'sketch.ino.hex');
  assert.equal(new TextDecoder().decode(found.bytes), ':00000001FF\n');
});

test('changed code, or another board, is built as usual', async () => {
  forgetPrebuiltIndex();
  const { fetchImpl } = site({
    'prebuilt/index.json': JSON.stringify({ boards: { uno: { [textHash(code)]: { file: 'uno/abc.hex', filename: 'sketch.ino.hex' } } } }),
    'prebuilt/uno/abc.hex': ':00000001FF\n',
  });
  assert.equal(await findPrebuilt(uno, code + ' ', { fetchImpl }), null);
  assert.equal(await findPrebuilt(boardById('nano'), code, { fetchImpl }), null);
});

test('no index, or a broken connection, just means no shortcut', async () => {
  forgetPrebuiltIndex();
  assert.equal(await findPrebuilt(uno, code, site({}).fetchImpl), null);
  forgetPrebuiltIndex();
  const offline = async () => {
    throw new TypeError('Failed to fetch');
  };
  assert.equal(await findPrebuilt(uno, code, { fetchImpl: offline }), null);
  // and it tries the index again next time
  const { fetchImpl, asked } = site({});
  await findPrebuilt(uno, code, { fetchImpl });
  assert.deepEqual(asked, ['prebuilt/index.json']);
});

test('build results turn into bytes, or an error with the compiler output', () => {
  const ok = fromBuildResult({ ok: true, filename: 'a.hex', artifact: btoa('hi'), log: 'x' });
  assert.equal(new TextDecoder().decode(ok.bytes), 'hi');
  assert.throws(
    () => fromBuildResult({ ok: false, error: "The code didn't compile.", log: 'sketch.ino:1:1: error' }),
    e => e instanceof BuildError && /didn't compile/.test(e.message) && /sketch\.ino/.test(e.log),
  );
});
