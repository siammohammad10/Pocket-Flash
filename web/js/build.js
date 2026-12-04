// Getting a file to flash: an example built ahead of time, the build server, or a build on GitHub
// (github-build.js). All three hand back the same shape: { bytes, filename, log }.

import { textHash } from './projects.js';

export class BuildError extends Error {
  constructor(message, log = '') {
    super(message);
    this.name = 'BuildError';
    this.log = log;
  }
}

const base64ToBytes = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));

/** Turns the build server's JSON into { bytes, filename, log }, or throws BuildError with the compiler output. */
export function fromBuildResult(body, fallbackError = 'Build failed.') {
  if (!body || !body.ok) throw new BuildError(body?.error || fallbackError, body?.log || '');
  return { bytes: base64ToBytes(body.artifact), filename: body.filename, log: body.log || '' };
}

/** Returns { bytes, filename, log }. Throws BuildError with the compiler output when the code doesn't compile. */
export async function buildOnServer(serverUrl, board, code, { signal } = {}) {
  if (!serverUrl) throw new BuildError('No build server is set. Add one in Settings, or flash a file you built yourself.');
  let res;
  try {
    res = await fetch(serverUrl.replace(/\/+$/, '') + '/build', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ board: board.id, code }),
      signal,
    });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new BuildError(`Couldn't reach the build server at ${serverUrl}. Check your internet connection and the address in Settings.`);
  }
  let body;
  try {
    body = await res.json();
  } catch {
    throw new BuildError(`The build server answered with HTTP ${res.status} and no details.`);
  }
  if (!res.ok && body?.ok) body = { ok: false, error: `Build failed (HTTP ${res.status}).` };
  return fromBuildResult(body, `Build failed (HTTP ${res.status}).`);
}

/* ---------- Examples built ahead of time ----------
   Every example is built when the app is published (server/prebuild.mjs), into prebuilt/ next to the app,
   so an unchanged example flashes with no build server. index.json maps each board's code hashes to files. */

let prebuiltIndex = null;

/** The file built ahead of time for exactly this code on this board, or null. Never throws. */
export async function findPrebuilt(board, code, { fetchImpl = (...a) => globalThis.fetch(...a), base = 'prebuilt/' } = {}) {
  try {
    prebuiltIndex ||= fetchImpl(base + 'index.json').then(res => (res.ok ? res.json() : null));
    const index = await prebuiltIndex.catch(() => null);
    if (!index) prebuiltIndex = null; // try again next time, in case the connection was down
    const entry = index?.boards?.[board.id]?.[textHash(code)];
    if (!entry) return null;
    const res = await fetchImpl(base + entry.file);
    if (!res.ok) return null;
    return { bytes: new Uint8Array(await res.arrayBuffer()), filename: entry.filename, log: '' };
  } catch {
    return null;
  }
}

export function forgetPrebuiltIndex() {
  prebuiltIndex = null;
}
