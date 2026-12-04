// Reading and writing project files on GitHub through its REST API, straight from the browser.
// Public repos can be read without a token. Writing needs a fine-grained personal access token
// with "Contents: read and write" on the repo; it stays in this browser and is only sent to api.github.com.

const API = 'https://api.github.com';
export const SOURCE_FILE = /\.(ino|c|cpp|h|v|sv)$/i;

export class GitHubError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'GitHubError';
    this.status = status;
  }
}

/** UTF-8 text to base64 and back, for the contents API. */
export function toBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
export function fromBase64(b64) {
  const binary = atob(b64.replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(binary, c => c.charCodeAt(0)));
}

/**
 * Understands what people paste: "owner/repo", "owner/repo/folder/file.ino",
 * github.com links to a repo, a folder (tree) or a file (blob), and raw.githubusercontent.com links.
 */
export function parseGitHubLocation(text) {
  let s = String(text || '').trim();
  if (!s) return null;
  let branch = null;
  const raw = s.match(/^(?:https?:\/\/)?raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/i);
  if (raw) return { owner: raw[1], repo: raw[2], branch: raw[3], path: decodeURIComponent(raw[4]) };
  s = s.replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
  const parts = s.split('/').filter(Boolean);
  if (parts.length < 2) return null;
  const [owner, repoPart, ...rest] = parts;
  const repo = repoPart.replace(/\.git$/, '');
  if (!/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(repo)) return null;
  if (rest[0] === 'blob' || rest[0] === 'tree') {
    branch = rest[1] || null;
    rest.splice(0, 2);
  }
  return { owner, repo, branch, path: rest.map(decodeURIComponent).join('/') };
}

export class GitHub {
  constructor(token = '', fetchImpl = (...args) => globalThis.fetch(...args)) {
    this.token = token.trim();
    this.fetch = fetchImpl;
  }

  async request(method, path, body, extraHeaders = {}) {
    const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...extraHeaders };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    if (body) headers['Content-Type'] = 'application/json';
    let res;
    try {
      res = await this.fetch(API + path, { method, headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
    } catch {
      throw new GitHubError("Couldn't reach GitHub. Check your connection.", 0);
    }
    const data = await res.json().catch(() => ({}));
    if (res.ok) return data;
    throw new GitHubError(this.explain(res.status, data, method), res.status);
  }

  explain(status, data, method) {
    if (status === 401) return "GitHub didn't accept the token. It may have expired; make a new one in Settings.";
    if (status === 403 && /rate limit/i.test(data.message || '')) {
      return this.token
        ? 'GitHub says too many requests. Wait a few minutes and try again.'
        : 'GitHub limits reading without a token to 60 requests an hour. Add a token in Settings, or wait.';
    }
    if (status === 403 || (status === 404 && method !== 'GET' && this.token)) {
      return "The token can't write to this repo. Give it \"Contents: read and write\" access to the repo on GitHub.";
    }
    if (status === 404) {
      return this.token
        ? "GitHub couldn't find that. Check the repo and path, and that the token can see the repo."
        : "GitHub couldn't find that. If the repo is private, add a token in Settings.";
    }
    const message = data.message || '';
    if (status === 409 && /empty/i.test(message)) return 'This repo is empty. Add a README on GitHub first, then push.';
    if (status === 409) return 'The file changed on GitHub since you last pulled it. Pull first, then push.';
    if (status === 422 && /sha/i.test(message)) return 'There is already a file at that path on GitHub. Open it from GitHub, or pick another folder.';
    return `GitHub answered ${status}${data.message ? `: ${data.message}` : ''}.`;
  }

  static encodePath(path) {
    return path.split('/').filter(Boolean).map(encodeURIComponent).join('/');
  }

  /** The signed-in user's login. Checks the token. */
  async login() {
    return (await this.request('GET', '/user')).login;
  }

  async defaultBranch(owner, repo) {
    return (await this.request('GET', `/repos/${owner}/${repo}`)).default_branch;
  }

  /** A file's text and its blob sha, or a folder's listing as { folder: [{ name, path, type }] }. */
  async contents(owner, repo, path, branch) {
    const ref = branch ? `?ref=${encodeURIComponent(branch)}` : '';
    const data = await this.request('GET', `/repos/${owner}/${repo}/contents/${GitHub.encodePath(path)}${ref}`);
    if (Array.isArray(data)) return { folder: data.map(({ name, path: p, type }) => ({ name, path: p, type })) };
    if (data.type !== 'file') throw new GitHubError(`${path} isn't a file PocketFlash can open.`, 400);
    if (data.encoding !== 'base64' || typeof data.content !== 'string') {
      throw new GitHubError(`${path} is too big to open here (1 MB at most).`, 400);
    }
    return { text: fromBase64(data.content), sha: data.sha, path: data.path };
  }

  /**
   * Opens a source file from a location: a file, or a folder holding a sketch. In a folder it picks the .ino
   * named after the folder, then main.c, then top.v, then the only source file. Returns { owner, repo, branch, path, text, sha }.
   */
  async open(location) {
    const { owner, repo } = location;
    const branch = location.branch || (await this.defaultBranch(owner, repo));
    const path = location.path || '';
    const found = await this.contents(owner, repo, path, branch);
    if (!found.folder) return { owner, repo, branch, path: found.path, text: found.text, sha: found.sha };

    const files = found.folder.filter(f => f.type === 'file' && SOURCE_FILE.test(f.name));
    const folderName = path.split('/').filter(Boolean).pop() || repo;
    const pick =
      files.find(f => f.name.toLowerCase() === `${folderName.toLowerCase()}.ino`) ||
      files.find(f => f.name === 'main.c') ||
      files.find(f => f.name === 'top.v') ||
      (files.filter(f => /\.ino$/i.test(f.name)).length === 1 && files.find(f => /\.ino$/i.test(f.name))) ||
      (files.length === 1 && files[0]);
    if (!pick) {
      const where = path ? `${owner}/${repo}/${path}` : `${owner}/${repo}`;
      throw new GitHubError(
        files.length
          ? `${where} has several source files. Paste the link to the one you want.`
          : `${where} has no .ino, .c or .v file. Paste the link to the sketch's folder or file.`,
        400,
      );
    }
    const file = await this.contents(owner, repo, pick.path, branch);
    return { owner, repo, branch, path: file.path, text: file.text, sha: file.sha };
  }

  /** The current sha of a file, or null if it doesn't exist yet. */
  async shaOf(owner, repo, path, branch) {
    try {
      const found = await this.contents(owner, repo, path, branch);
      return found.folder ? null : found.sha;
    } catch (e) {
      if (e.status === 404) return null;
      throw e;
    }
  }

  /**
   * Creates or updates a file in one commit. Pass the sha you last pulled; GitHub refuses the write if the
   * file changed since. Returns the new sha.
   */
  async put(owner, repo, path, text, { branch, sha, message }) {
    const body = { message, content: toBase64(text), branch };
    if (sha) body.sha = sha;
    const data = await this.request('PUT', `/repos/${owner}/${repo}/contents/${GitHub.encodePath(path)}`, body);
    return data.content.sha;
  }
}
