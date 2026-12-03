// Builds real programs on a running server and checks what comes back.
// Usage: node server/smoke-test.mjs http://localhost:8080
import { EXAMPLES, exampleCode } from '../web/js/examples.js';
import { boardById } from '../web/js/boards.js';

const server = process.argv[2] || 'http://localhost:8080';

const blink = `void setup() { pinMode(LED_BUILTIN, OUTPUT); }
void loop() { digitalWrite(LED_BUILTIN, HIGH); delay(500); digitalWrite(LED_BUILTIN, LOW); delay(500); }
`;
const picoBlink = `#include <stdio.h>
#include "pico/stdlib.h"
int main() {
    stdio_init_all();
    while (true) { printf("hi\\n"); sleep_ms(500); }
}
`;

async function build(board, code) {
  const res = await fetch(server + '/build', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ board, code }) });
  return res.json();
}

let failed = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? '  ' + detail : ''}`);
  if (!ok) failed++;
}

for (const board of ['uno', 'nano', 'nano-old', 'mega']) {
  const r = await build(board, blink);
  const text = r.ok ? Buffer.from(r.artifact, 'base64').toString() : '';
  check(`${board}: Blink builds to Intel HEX`, r.ok && text.startsWith(':') && text.includes(':00000001FF'), r.ok ? `${text.length} chars` : r.log);
}

// ESP32 boards return a merged image: the second-stage bootloader (at 0x1000 on the ESP32, 0x0 on the S3 and C3)
// and the app at 0x10000 both start with the 0xE9 image magic.
for (const [board, bootloaderAt] of [['esp32', 0x1000], ['esp32s3', 0], ['esp32c3', 0], ['esp32c3-uart', 0]]) {
  const started = Date.now();
  const r = await build(board, blink.replaceAll('LED_BUILTIN', '4'));
  const bytes = r.ok ? Buffer.from(r.artifact, 'base64') : Buffer.alloc(0);
  const ok = r.ok && bytes.length > 0x10000 && bytes[bootloaderAt] === 0xe9 && bytes[0x10000] === 0xe9;
  check(`${board}: Blink builds to a merged image`, ok, r.ok ? `${bytes.length} bytes in ${Date.now() - started} ms` : r.error + '\n' + r.log);
}

const bad = await build('uno', 'void setup() { notAFunction(); }\nvoid loop() {}\n');
check('uno: a compile error comes back with the line', !bad.ok && /sketch\.ino:1:\d+/.test(bad.log) && !bad.log.includes('/tmp/'), bad.log?.split('\n')[0]);

for (const board of ['pico', 'pico2']) {
  const started = Date.now();
  const r = await build(board, picoBlink);
  const bytes = r.ok ? Buffer.from(r.artifact, 'base64') : Buffer.alloc(0);
  const magic = bytes.length >= 4 && bytes.readUInt32LE(0) === 0x0a324655;
  check(`${board}: builds to UF2`, r.ok && magic && bytes.length % 512 === 0, r.ok ? `${bytes.length} bytes in ${Date.now() - started} ms` : r.log);
}

const badPico = await build('pico', 'int main() { return nope; }\n');
check('pico: a compile error comes back with the line', !badPico.ok && /main\.c:1:\d+/.test(badPico.log), badPico.log?.split('\n').find(l => l.includes('error')));

// Every example the app offers should compile: one board per kind, and every ESP32 chip, since their pins differ.
for (const [kind, board] of [['arduino', 'uno'], ['esp32', 'esp32'], ['esp32', 'esp32s3'], ['esp32', 'esp32c3'], ['c', 'pico']]) {
  for (const example of EXAMPLES[kind]) {
    const r = await build(board, exampleCode(example, boardById(board)));
    check(`${board}: example "${example.name}" builds`, r.ok, r.ok ? '' : r.log?.split('\n').filter(l => /error/.test(l)).join('\n'));
  }
}

const unknown = await fetch(server + '/build', { method: 'POST', body: JSON.stringify({ board: 'zx81', code: 'x' }) });
check('unknown boards are refused', unknown.status === 400);

process.exit(failed ? 1 : 0);
