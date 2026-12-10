// Flashes an ESP32 in Espressif's QEMU (started in download mode, serial on TCP) with PocketFlash's own
// ESP32 code. QEMU has no DTR/RTS, so the reset lines do nothing; the ROM is already waiting.
import net from 'node:net';
import fs from 'node:fs';
import { ByteQueue } from '../../../web/js/bytes.js';
import { flashEsp32 } from '../../../web/js/flash/esp32.js';
import { boardById } from '../../../web/js/boards.js';

const [port, binPath, boardId] = process.argv.slice(2);
const sock = net.connect(Number(port), '127.0.0.1');
await new Promise((res, rej) => sock.once('connect', res).once('error', rej));
const queue = new ByteQueue();
sock.on('data', b => queue.push(new Uint8Array(b)));
const conn = {
  queue,
  write: bytes => new Promise(res => sock.write(Buffer.from(bytes), res)),
  setSignals: async () => {},
  setBaudRate: async () => {}, // QEMU's UART takes any speed
  close: async () => sock.destroy(),
};
const image = new Uint8Array(fs.readFileSync(binPath));
const board = boardById(boardId);
const t0 = Date.now();
await flashEsp32(conn, image, board, { fastBaud: process.env.FAST === '0' ? 0 : 460800, log: m => console.log(`[${((Date.now() - t0) / 1000).toFixed(2)} s] ${m}`) });
console.log(`flash took ${((Date.now() - t0) / 1000).toFixed(2)} s`);
sock.destroy();
process.exit(0);
