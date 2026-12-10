// Flashes an emulated AVR board (avr-sim) with PocketFlash's own STK500v1/v2 code, then watches its serial output.
// Usage: node flash-avr.mjs <avr-sim pid> <program.hex> [board id]    (TRACE=1 shows every byte)
import fs from 'node:fs';
import { execSync } from 'node:child_process';
import { ByteQueue, sleep } from '../../../web/js/bytes.js';
import { parseIntelHex } from '../../../web/js/flash/intelhex.js';
import { flashStk500v1 } from '../../../web/js/flash/stk500v1.js';
import { flashStk500v2 } from '../../../web/js/flash/stk500v2.js';
import { boardById } from '../../../web/js/boards.js';

const [simPid, hexPath, boardId = 'uno'] = process.argv.slice(2);
const pty = fs.realpathSync('/tmp/simavr-uart0');
execSync(`stty -F ${pty} raw -echo`);
const fd = fs.openSync(pty, 'r+');
const queue = new ByteQueue();
const seen = [];
const rs = fs.createReadStream(null, { fd, autoClose: false });
const T0 = Date.now(); const trace = process.env.TRACE ? (...a) => console.log(((Date.now() - T0) / 1000).toFixed(3), ...a) : () => {};
rs.on('data', b => { trace('<-', b.length, b.subarray(0, 8).toString('hex')); queue.push(new Uint8Array(b)); seen.push(b); });
let lastDtr = false;
const conn = {
  queue,
  write: bytes => (trace('->', bytes.length, Buffer.from(bytes).subarray(0, 8).toString('hex')), new Promise((res, rej) => fs.write(fd, Buffer.from(bytes), e => (e ? rej(e) : res())))),
  setSignals: async ({ dtr }) => {
    if (dtr && !lastDtr) process.kill(Number(simPid), 'SIGUSR1'); // DTR going active resets the Uno
    lastDtr = dtr;
  },
  close: async () => {},
};

const parsed = parseIntelHex(fs.readFileSync(hexPath, 'utf8'));
let image = parsed.data || parsed;
if (process.env.PAD) {
  // the real program, then filler up to PAD bytes, to test addresses above 64 KB and 128 KB
  const big = new Uint8Array(Number(process.env.PAD));
  for (let i = 0; i < big.length; i++) big[i] = (i * 31 + (i >> 8)) & 0xff;
  big.set(image);
  image = big;
}
const t0 = Date.now();
const board = boardById(boardId);
const flash = board.method === 'stk500v2' ? flashStk500v2 : flashStk500v1;
console.log(`${board.name}, ${board.method}`);
await flash(conn, image, board, {
  log: m => console.log(`[${((Date.now() - t0) / 1000).toFixed(2)} s] ${m}`),
  onProgress: () => {},
});
console.log(`flash took ${((Date.now() - t0) / 1000).toFixed(2)} s`);

// now the sketch should be running: watch it, then talk to it
seen.length = 0;
queue.clear();
await sleep(3300);
await conn.write(new TextEncoder().encode('hello uno\n'));
await sleep(700);
console.log('--- serial output after flashing ---\n' + Buffer.concat(seen).toString());
process.exit(0);
