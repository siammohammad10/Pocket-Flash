// Sends code to the build server and gets back a file to flash.

export class BuildError extends Error {
  constructor(message, log = '') {
    super(message);
    this.name = 'BuildError';
    this.log = log;
  }
}

const base64ToBytes = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));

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
  if (!res.ok || !body.ok) throw new BuildError(body.error || `Build failed (HTTP ${res.status}).`, body.log || '');
  return { bytes: base64ToBytes(body.artifact), filename: body.filename, log: body.log || '' };
}
