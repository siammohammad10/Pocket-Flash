// PocketFlash build server: compiles code sent from the app and returns a file to flash.
// No dependencies beyond Node. Runs in the Docker image in this folder, which has the toolchains.
//
//   POST /build  { "board": "uno", "code": "..." }
//     -> { ok: true, filename, artifact (base64), log }
//     -> { ok: false, error, log }     when the code doesn't compile
//   GET /health  -> { ok: true, boards: [...] }
//
// Environment:
//   PORT              default 8080
//   ALLOWED_ORIGINS   comma-separated origins allowed to call the server, or * (default)
//   PICO_WORK         folder with the prepared Pico projects (see prepare-pico.sh)
//   ARDUINO_CLI       path to arduino-cli (default: arduino-cli)
//   BUILDS_PER_MINUTE builds one address may start in a minute (default 12)

import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const PORT = Number(process.env.PORT || 8080);
const ALLOWED = (process.env.ALLOWED_ORIGINS || '*').split(',').map(s => s.trim()).filter(Boolean);
const PICO_WORK = process.env.PICO_WORK || '/opt/pocketflash/pico';
const ARDUINO_CLI = process.env.ARDUINO_CLI || 'arduino-cli';

const MAX_CODE = 200 * 1024; // bytes of source code
const MAX_LOG = 64 * 1024; // bytes of compiler output sent back
const BUILD_TIMEOUT = 120 * 1000;
const MAX_RUNNING = Number(process.env.MAX_RUNNING || 2);
const RATE = { builds: Number(process.env.BUILDS_PER_MINUTE || 12), perMs: 60 * 1000 }; // per client address

export const TARGETS = {
  uno: { kind: 'arduino', fqbn: 'arduino:avr:uno' },
  nano: { kind: 'arduino', fqbn: 'arduino:avr:nano:cpu=atmega328' },
  'nano-old': { kind: 'arduino', fqbn: 'arduino:avr:nano:cpu=atmega328old' },
  mega: { kind: 'arduino', fqbn: 'arduino:avr:mega:cpu=atmega2560' },
  esp32: { kind: 'arduino', fqbn: 'esp32:esp32:esp32', output: 'esp32', bootloaderAt: 0x1000 },
  esp32s3: { kind: 'arduino', fqbn: 'esp32:esp32:esp32s3:CDCOnBoot=cdc', output: 'esp32', bootloaderAt: 0x0 },
  esp32c3: { kind: 'arduino', fqbn: 'esp32:esp32:esp32c3:CDCOnBoot=cdc', output: 'esp32', bootloaderAt: 0x0 },
  'esp32c3-uart': { kind: 'arduino', fqbn: 'esp32:esp32:esp32c3', output: 'esp32', bootloaderAt: 0x0 },
  pico: { kind: 'pico', sdkBoard: 'pico' },
  pico2: { kind: 'pico', sdkBoard: 'pico2' },
};

/* ---------- Running the compiler ---------- */

// Only these variables reach the compiler, so nothing secret in the server's environment leaks into a build.
const SAFE_ENV = ['PATH', 'HOME', 'LANG', 'PICO_SDK_PATH', 'ARDUINO_DIRECTORIES_DATA', 'ARDUINO_DIRECTORIES_USER', 'ARDUINO_DIRECTORIES_DOWNLOADS'];

export function run(cmd, args, { cwd, timeout = BUILD_TIMEOUT } = {}) {
  return new Promise(resolve => {
    const env = Object.fromEntries(SAFE_ENV.filter(k => process.env[k]).map(k => [k, process.env[k]]));
    const child = spawn(cmd, args, { cwd, env, detached: true });
    let output = '';
    const add = chunk => {
      if (output.length < MAX_LOG * 2) output += chunk.toString();
    };
    child.stdout.on('data', add);
    child.stderr.on('data', add);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        process.kill(-child.pid, 'SIGKILL'); // the whole process group: make spawns compilers
      } catch {
        // already gone
      }
    }, timeout);
    child.on('error', err => {
      clearTimeout(timer);
      resolve({ code: -1, output: `Couldn't start ${cmd}: ${err.message}`, timedOut });
    });
    child.on('close', code => {
      clearTimeout(timer);
      resolve({ code, output, timedOut });
    });
  });
}

/** Removes server paths from compiler output, so errors read "sketch.ino:5:3" instead of "/tmp/pf-a8Hq/...". */
export function cleanLog(text, replacements) {
  let out = text;
  for (const [from, to] of replacements) out = out.split(from).join(to);
  if (out.length > MAX_LOG) out = out.slice(0, MAX_LOG) + '\n… (output cut off)';
  return out;
}

async function buildArduino(target, code) {
  const dir = await mkdtemp(path.join(tmpdir(), 'pf-'));
  try {
    const sketchDir = path.join(dir, 'sketch');
    await mkdir(sketchDir);
    await writeFile(path.join(sketchDir, 'sketch.ino'), code);
    const out = path.join(dir, 'out');
    const result = await run(ARDUINO_CLI, [
      'compile',
      '--fqbn', target.fqbn,
      '--output-dir', out,
      '--build-path', path.join(dir, 'build'),
      '--no-color',
      sketchDir,
    ]);
    const log = cleanLog(result.output, [[sketchDir + path.sep, ''], [sketchDir, 'sketch'], [dir, '']]);
    if (result.timedOut) return { ok: false, error: 'The build took too long and was stopped.', log };
    if (result.code !== 0) return { ok: false, error: "The code didn't compile.", log };
    if (target.output === 'esp32') {
      return { ok: true, filename: 'sketch.ino.merged.bin', bytes: await esp32Image(out, path.join(dir, 'build'), target.bootloaderAt), log };
    }
    const hex = await readFile(path.join(out, 'sketch.ino.hex'));
    return { ok: true, filename: 'sketch.ino.hex', bytes: hex, log };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// The ESP32 family needs its second-stage bootloader, partition table and app written at fixed addresses.
// arduino-esp32 3.x merges them into one image that starts at 0x0; older cores leave the pieces.
// The bootloader goes at 0x1000 on the original ESP32 and at 0x0 on the S3 and C3.
export const esp32Layout = (bootloaderAt = 0x1000) => [
  ['sketch.ino.bootloader.bin', bootloaderAt],
  ['sketch.ino.partitions.bin', 0x8000],
  ['boot_app0.bin', 0xe000],
  ['sketch.ino.bin', 0x10000],
];

async function firstFile(...candidates) {
  for (const file of candidates) {
    try {
      return await readFile(file);
    } catch {
      // try the next place
    }
  }
  return null;
}

async function esp32Image(out, build, bootloaderAt) {
  const merged = await firstFile(path.join(out, 'sketch.ino.merged.bin'), path.join(build, 'sketch.ino.merged.bin'));
  if (merged) return trimErased(merged);
  const parts = [];
  for (const [name, offset] of esp32Layout(bootloaderAt)) {
    const bytes = await firstFile(path.join(out, name), path.join(build, name));
    if (bytes) parts.push([bytes, offset]);
    else if (name !== 'boot_app0.bin') throw new Error(`The ESP32 build has no ${name}`);
  }
  return mergeImage(parts);
}

/** Lays out [bytes, offset] pairs in one image starting at 0, with 0xFF (erased flash) in the gaps. */
export function mergeImage(parts) {
  const end = Math.max(...parts.map(([b, o]) => o + b.length));
  const image = Buffer.alloc(end, 0xff);
  for (const [bytes, offset] of parts) bytes.copy(image, offset);
  return image;
}

/** Drops trailing 0xFF, which some tools pad up to the flash size. Erased flash reads 0xFF anyway. */
export function trimErased(image) {
  let end = image.length;
  while (end > 0 && image[end - 1] === 0xff) end--;
  return image.subarray(0, Math.ceil(end / 4) * 4);
}

// Each Pico board has one prepared project; builds for the same board take turns,
// and only main.c changes, so a build recompiles one file and relinks.
const picoLocks = new Map();
function withLock(key, fn) {
  const previous = picoLocks.get(key) || Promise.resolve();
  const next = previous.then(fn, fn);
  picoLocks.set(key, next.catch(() => {}));
  return next;
}

async function buildPico(target, code) {
  return withLock(target.sdkBoard, async () => {
    const project = path.join(PICO_WORK, target.sdkBoard);
    const source = path.join(project, 'src', 'main.c');
    const uf2 = path.join(project, 'build', 'app.uf2');
    await writeFile(source, code);
    await rm(uf2, { force: true });
    const result = await run('cmake', ['--build', path.join(project, 'build'), '--', '-j2']);
    const log = cleanLog(result.output, [[path.join(project, 'src') + path.sep, ''], [project, '']]);
    if (result.timedOut) return { ok: false, error: 'The build took too long and was stopped.', log };
    if (result.code !== 0) return { ok: false, error: "The code didn't compile.", log: onlyErrors(log) };
    return { ok: true, filename: 'app.uf2', bytes: await readFile(uf2), log: sizeLine(log) };
  });
}

// make's progress lines aren't useful to someone fixing their code; keep the compiler's messages.
function onlyErrors(log) {
  const lines = log.split('\n').filter(l => !/^\[\s*\d+%\]/.test(l) && !/^g?make(\[\d+\])?: /.test(l));
  return lines.join('\n').trim();
}
function sizeLine(log) {
  return log.includes('error') || log.includes('warning') ? onlyErrors(log) : '';
}

/* ---------- Limits ---------- */

let running = 0;
const waiting = [];
function slot() {
  if (running < MAX_RUNNING) {
    running++;
    return Promise.resolve();
  }
  return new Promise(resolve => waiting.push(resolve));
}
function release() {
  const next = waiting.shift();
  if (next) next();
  else running--;
}

const recent = new Map();
export function allowed(address, now = Date.now()) {
  const times = (recent.get(address) || []).filter(t => now - t < RATE.perMs);
  if (times.length >= RATE.builds) {
    recent.set(address, times);
    return false;
  }
  times.push(now);
  recent.set(address, times);
  return true;
}

/* ---------- HTTP ---------- */

function cors(req, res) {
  const origin = req.headers.origin;
  if (ALLOWED.includes('*')) res.setHeader('Access-Control-Allow-Origin', '*');
  else if (origin && ALLOWED.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > MAX_CODE + 1024) {
        reject(new Error('too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export async function handleBuild(body) {
  let request;
  try {
    request = JSON.parse(body);
  } catch {
    return [400, { ok: false, error: 'Send JSON: { "board": "...", "code": "..." }' }];
  }
  const target = TARGETS[request.board];
  if (!target) return [400, { ok: false, error: `Unknown board "${request.board}". Known boards: ${Object.keys(TARGETS).join(', ')}.` }];
  if (typeof request.code !== 'string' || !request.code.trim()) return [400, { ok: false, error: 'There is no code to build.' }];
  if (Buffer.byteLength(request.code) > MAX_CODE) return [413, { ok: false, error: 'The code is too long to build here (200 KB at most).' }];

  await slot();
  try {
    const result = target.kind === 'arduino' ? await buildArduino(target, request.code) : await buildPico(target, request.code);
    if (!result.ok) return [200, result];
    return [200, { ok: true, filename: result.filename, artifact: result.bytes.toString('base64'), log: result.log }];
  } finally {
    release();
  }
}

export function createServer() {
  return http.createServer(async (req, res) => {
    cors(req, res);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      return res.end();
    }
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && (url.pathname === '/health' || url.pathname === '/')) {
      return send(res, 200, { ok: true, boards: Object.keys(TARGETS) });
    }
    if (req.method === 'POST' && url.pathname === '/build') {
      const address = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
      if (!allowed(address)) return send(res, 429, { ok: false, error: 'Too many builds in a minute. Wait a moment and try again.' });
      let body;
      try {
        body = await readBody(req);
      } catch {
        return send(res, 413, { ok: false, error: 'The code is too long to build here (200 KB at most).' });
      }
      try {
        const [status, result] = await handleBuild(body);
        return send(res, status, result);
      } catch (e) {
        console.error(e);
        return send(res, 500, { ok: false, error: 'The build server ran into a problem. Try again.' });
      }
    }
    send(res, 404, { ok: false, error: 'Not found' });
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  createServer().listen(PORT, () => console.log(`PocketFlash build server on port ${PORT}`));
}
