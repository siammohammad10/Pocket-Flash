// Builds real programs on a running server and checks what comes back.
// Usage: node server/smoke-test.mjs http://localhost:8080
import { EXAMPLES, VERILOG_EXAMPLES, exampleCode } from '../web/js/examples.js';
import { boardById } from '../web/js/boards.js';
import { parseIntelHex } from '../web/js/flash/intelhex.js';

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

// iCE40 boards return a bitstream: a comment block, then the sync word 7E AA 99 7E.
for (const [board, kind] of [['icebreaker', 'icebreaker'], ['upduino3', 'upduino']]) {
  const started = Date.now();
  const r = await build(board, VERILOG_EXAMPLES[kind][0].code);
  const bytes = r.ok ? Buffer.from(r.artifact, 'base64') : Buffer.alloc(0);
  const ok = r.ok && bytes.subarray(0, 256).includes(Buffer.from([0x7e, 0xaa, 0x99, 0x7e])) && bytes.length > 100000;
  check(`${board}: ${VERILOG_EXAMPLES[kind][0].name} builds to a bitstream`, ok, r.ok ? `${bytes.length} bytes in ${Date.now() - started} ms\n${r.log}` : r.log);
}
const badVerilog = await build('icebreaker', 'module top(input CLK, output LEDR_N);\n  reg [3:0] c\n  always @(posedge CLK) c <= c + 1;\nendmodule\n');
check('icebreaker: a Verilog error comes back with the line', !badVerilog.ok && /top\.v:3/.test(badVerilog.log) && !badVerilog.log.includes('/tmp/'), badVerilog.log);
const unpinned = await build('upduino3', 'module top(input clk, output nope);\n  assign nope = clk;\nendmodule\n');
check('upduino3: a port with no pin is explained', !unpinned.ok && /board's pin names/.test(unpinned.log), unpinned.log);

// MSP430: Intel HEX with the reset vector at 0xFFFE
{
  const r = await build('msp430fr6989', EXAMPLES.msp430fr6989[0].code);
  const segments = r.ok ? parseIntelHex(Buffer.from(r.artifact, 'base64').toString(), { maxSize: 0x24000 }).segments : [];
  const resetVector = segments.some(seg => seg.at <= 0xfffe && seg.at + seg.data.length >= 0x10000);
  const inFram = segments.every(seg => seg.at >= 0x4400);
  check('msp430fr6989: Blink builds to Intel HEX with a reset vector', r.ok && resetVector && inFram, r.ok ? `${segments.map(seg => `0x${seg.at.toString(16)}+${seg.data.length}`).join(' ')}\n${r.log}` : r.log);
  const badC = await build('msp430fr6989', '#include <msp430.h>\nint main(void) { return nope; }\n');
  check('msp430fr6989: a compile error comes back with the line', !badC.ok && /main\.c:2:\d+/.test(badC.log) && !badC.log.includes('/tmp/'), badC.log);
}

// Every example the app offers should compile: one board per kind, and every ESP32 chip, since their pins differ.
const perBoard = [['arduino', 'uno'], ['esp32', 'esp32'], ['esp32', 'esp32s3'], ['esp32', 'esp32c3'], ['c', 'pico'], ['icebreaker', 'icebreaker'], ['upduino', 'upduino3'], ['msp430fr6989', 'msp430fr6989']];
for (const [kind, board] of perBoard) {
  for (const example of EXAMPLES[kind]) {
    const r = await build(board, exampleCode(example, boardById(board)));
    check(`${board}: example "${example.name}" builds`, r.ok, r.ok ? '' : r.log?.split('\n').filter(l => /error/.test(l)).join('\n'));
  }
}

const unknown = await fetch(server + '/build', { method: 'POST', body: JSON.stringify({ board: 'zx81', code: 'x' }) });
check('unknown boards are refused', unknown.status === 400);

process.exit(failed ? 1 : 0);
