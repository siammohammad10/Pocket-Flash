// A small stand-in for GitHub's REST API, used only by the tests. It keeps files in memory, checks the
// token and the blob sha the way the contents API does, and answers through a fetch-shaped function.
// For builds on GitHub it also takes workflow dispatches, lists runs and deletes branches; `onDispatch`
// plays the part of the runner.
import { createHash } from 'node:crypto';

const blobSha = text => createHash('sha1').update(`blob ${Buffer.byteLength(text)}\0${text}`).digest('hex');

export class FakeGitHub {
  constructor({ token = 'good-token', login = 'octo', repos = {} } = {}) {
    this.token = token;
    this.loginName = login;
    // repos: { 'owner/repo': { private, defaultBranch, writable, files: { path: text } } }
    this.repos = {};
    for (const [name, r] of Object.entries(repos)) this.addRepo(name, r);
    this.requests = [];
    this.fetch = this.fetch.bind(this);
  }

  addRepo(name, { isPrivate = false, defaultBranch = 'main', writable = true, workflows = true, actions = true, files = {} } = {}) {
    this.repos[name] = { isPrivate, defaultBranch, writable, workflows, actions, branches: { [defaultBranch]: { ...files } }, commits: [], runs: [], dispatches: [], notReadyFor: 0 };
  }

  file(name, path, branch) {
    const r = this.repos[name];
    return r.branches[branch || r.defaultBranch][path];
  }

  async fetch(url, { method = 'GET', headers = {}, body } = {}) {
    const u = new URL(url);
    if (u.origin !== 'https://api.github.com') throw new Error(`unexpected host ${u.origin}`);
    this.requests.push({ method, path: u.pathname, auth: headers.Authorization });
    const auth = headers.Authorization;
    const signedIn = auth === `Bearer ${this.token}`;
    if (auth && !signedIn) return reply(401, { message: 'Bad credentials' });

    if (u.pathname === '/user') return signedIn ? reply(200, { login: this.loginName }) : reply(401, { message: 'Requires authentication' });

    const actions = u.pathname.match(/^\/repos\/([^/]+)\/([^/]+)\/(actions\/workflows\/([^/]+)\/dispatches|actions\/runs|git\/refs\/heads\/(.+))$/);
    if (actions) return this.actions(`${actions[1]}/${actions[2]}`, actions, method, body, signedIn);

    const m = u.pathname.match(/^\/repos\/([^/]+)\/([^/]+)(?:\/contents(?:\/(.*))?)?$/);
    if (!m) return reply(404, { message: 'Not Found' });
    const name = `${m[1]}/${m[2]}`;
    const repo = this.repos[name];
    if (!repo || (repo.isPrivate && !signedIn)) return reply(404, { message: 'Not Found' });
    if (m[3] === undefined && !u.pathname.includes('/contents')) return reply(200, { default_branch: repo.defaultBranch });

    const path = (m[3] || '').split('/').map(decodeURIComponent).join('/');
    if (method === 'GET') {
      const branch = u.searchParams.get('ref') || repo.defaultBranch;
      const files = repo.branches[branch];
      if (!files) return reply(404, { message: 'No commit found for the ref' });
      if (files[path] !== undefined && headers.Accept === 'application/vnd.github.raw+json') {
        return { ok: true, status: 200, json: async () => JSON.parse(files[path]) };
      }
      if (files[path] !== undefined) {
        return reply(200, { type: 'file', path, name: path.split('/').pop(), sha: blobSha(files[path]), encoding: 'base64', content: Buffer.from(files[path]).toString('base64').replace(/(.{60})/g, '$1\n') });
      }
      const prefix = path ? path + '/' : '';
      const entries = new Map();
      for (const p of Object.keys(files)) {
        if (!p.startsWith(prefix)) continue;
        const [first, ...more] = p.slice(prefix.length).split('/');
        entries.set(first, { name: first, path: prefix + first, type: more.length ? 'dir' : 'file' });
      }
      return entries.size ? reply(200, [...entries.values()]) : reply(404, { message: 'Not Found' });
    }
    if (method === 'PUT') {
      if (!signedIn) return reply(401, { message: 'Requires authentication' });
      if (!repo.writable) return reply(403, { message: 'Resource not accessible by personal access token' });
      if (path.startsWith('.github/workflows/') && !repo.workflows) return reply(403, { message: 'Resource not accessible by personal access token' });
      const req = JSON.parse(body);
      const files = repo.branches[req.branch || repo.defaultBranch];
      if (!files) return reply(422, { message: 'Branch not found' });
      const existing = files[path];
      if (existing !== undefined && !req.sha) return reply(422, { message: `Invalid request.\n\n"sha" wasn't supplied.` });
      if (existing !== undefined && req.sha !== blobSha(existing)) return reply(409, { message: `${path} does not match ${req.sha}` });
      const text = Buffer.from(req.content, 'base64').toString('utf8');
      files[path] = text;
      repo.commits.push({ path, message: req.message });
      return reply(existing === undefined ? 201 : 200, { content: { path, sha: blobSha(text) } });
    }
    return reply(405, { message: 'Method not allowed' });
  }

  actions(name, m, method, body, signedIn) {
    const repo = this.repos[name];
    if (!repo || !signedIn) return reply(404, { message: 'Not Found' });
    if (m[4] && method === 'POST') {
      if (!repo.actions) return reply(403, { message: 'Resource not accessible by personal access token' });
      const req = JSON.parse(body);
      const files = repo.branches[req.ref];
      if (!files || files[`.github/workflows/${m[4]}`] === undefined) return reply(404, { message: 'Not Found' });
      if (repo.notReadyFor > 0) {
        repo.notReadyFor--;
        return reply(404, { message: 'Not Found' });
      }
      repo.dispatches.push(req);
      const run = { id: repo.runs.length + 1, display_title: `PocketFlash build ${req.inputs.id}`, status: 'queued', conclusion: null, html_url: `https://github.com/${name}/actions/runs/${repo.runs.length + 1}` };
      repo.runs.unshift(run);
      this.onDispatch?.({ repo, run, inputs: req.inputs });
      return { ok: true, status: 204, json: async () => { throw new SyntaxError('no body'); } };
    }
    if (m[3] === 'actions/runs' && method === 'GET') {
      if (!repo.actions) return reply(403, { message: 'Resource not accessible by personal access token' });
      return reply(200, { workflow_runs: repo.runs });
    }
    if (m[5] && method === 'DELETE') {
      const branch = decodeURIComponent(m[5]);
      if (!repo.branches[branch]) return reply(422, { message: 'Reference does not exist' });
      delete repo.branches[branch];
      return { ok: true, status: 204, json: async () => { throw new SyntaxError('no body'); } };
    }
    return reply(405, { message: 'Method not allowed' });
  }
}

function reply(status, data) {
  return { ok: status >= 200 && status < 300, status, json: async () => data };
}
