// The Projects sheet and the GitHub dialog. The app hands this module its editor and board, and asks it
// where code should be saved: into the open project, or (with no project open) the app's own scratch space.

import { ProjectStore, slug, sourcePath, textHash } from './projects.js';
import { GitHub, GitHubError, parseGitHubLocation } from './github.js';

const $ = sel => document.querySelector(sel);

const remember = {
  get: key => {
    try {
      return localStorage.getItem('pocketflash.' + key) || '';
    } catch {
      return '';
    }
  },
  set: (key, value) => {
    try {
      localStorage.setItem('pocketflash.' + key, value);
    } catch {
      // not remembered; nothing else to do
    }
  },
};

function ago(time) {
  const s = Math.round((Date.now() - time) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(time).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/**
 * app: {
 *   editor, board() -> the selected board, boardName(id), kindOf(board),
 *   openBoard(id) selects a board without touching the code, saveScratch(code) keeps code outside any project,
 *   token() -> GitHub token, status(text, kind), log(text, kind), confirm(text) -> boolean
 * }
 */
export function setupProjects(app) {
  const store = new ProjectStore();
  let current = store.currentId ? store.get(store.currentId) : null;
  let saveTimer = null;

  const github = () => new GitHub(app.token());

  /* ---------- The open project ---------- */

  function setCurrent(project) {
    current = project;
    store.currentId = project ? project.id : null;
    renderButton();
  }

  function renderButton() {
    $('#project-name').textContent = current ? current.name : 'Not saved';
    $('#projects-btn').classList.toggle('unsaved', !current);
  }

  /** Called on every edit. Returns false when no project is open, so the app keeps the code itself. */
  function edited(code) {
    if (!current) return false;
    current = { ...current, code };
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 400);
    return true;
  }

  function flush() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (!current) return;
    try {
      const saved = store.update(current.id, { code: current.code, board: current.board, kind: current.kind });
      if (!saved) setCurrent(null); // deleted in another tab
    } catch (e) {
      app.status(e.message, 'bad');
    }
  }
  addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush());

  /**
   * The user picked another board. A project moves along to a board that uses the same language;
   * otherwise it's closed. Returns true if the editor's code stays as it is.
   */
  function boardChanged(board) {
    if (!current) return false;
    if (current.language === board.language) {
      current = { ...current, board: board.id, kind: app.kindOf(board) };
      flush();
      return true;
    }
    flush();
    app.status(`Closed ${current.name}, since the ${board.name} uses different code`);
    setCurrent(null);
    return false;
  }

  function open(project) {
    flush();
    app.openBoard(project.board);
    app.editor.value = project.code;
    setCurrent(store.get(project.id));
    app.status(`Opened ${project.name}`);
  }

  function saveAs(name) {
    const board = app.board();
    const project = store.create({
      name: name.trim() || 'Untitled',
      board: board.id,
      kind: app.kindOf(board),
      language: board.language,
      code: app.editor.value,
    });
    setCurrent(project);
    app.status(`Saved as ${project.name}`, 'ok');
    return project;
  }

  /* ---------- Projects sheet ---------- */

  const sheet = $('#projects');

  function renderSheet() {
    const linked = current?.github;
    $('#project-open').hidden = !current;
    $('#project-none').hidden = Boolean(current);
    if (current) {
      $('#project-rename').value = current.name;
      $('#project-meta').textContent = `${app.boardName(current.board)}, saved in this browser`;
      $('#project-link').hidden = !linked;
      if (linked) {
        const a = $('#project-link a');
        a.href = `https://github.com/${linked.owner}/${linked.repo}/blob/${encodeURIComponent(linked.branch)}/${linked.path
          .split('/')
          .map(encodeURIComponent)
          .join('/')}`;
        a.textContent = `${linked.owner}/${linked.repo}/${linked.path}`;
      }
      $('#project-pull').hidden = !linked;
      $('#project-push').textContent = linked ? 'Push' : 'Push to GitHub';
    } else {
      $('#project-new-name').value = '';
    }

    const list = $('#project-list');
    const others = store.list().filter(p => p.id !== current?.id);
    list.replaceChildren(
      ...others.map(p => {
        const li = document.createElement('li');
        const openBtn = document.createElement('button');
        openBtn.type = 'button';
        openBtn.className = 'project-row';
        const name = document.createElement('span');
        name.className = 'project-row-name';
        name.textContent = p.name;
        const meta = document.createElement('span');
        meta.className = 'project-row-meta';
        meta.textContent = [app.boardName(p.board), ago(p.updated), p.github ? 'on GitHub' : ''].filter(Boolean).join(', ');
        openBtn.append(name, meta);
        openBtn.addEventListener('click', () => {
          sheet.close();
          open(p);
        });
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'icon-btn small';
        del.setAttribute('aria-label', `Delete ${p.name}`);
        del.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>';
        del.addEventListener('click', () => {
          const question = p.github ? `Delete ${p.name} from this browser? The copy on GitHub stays.` : `Delete ${p.name}?`;
          if (!app.confirm(question)) return;
          store.remove(p.id);
          renderSheet();
        });
        li.append(openBtn, del);
        return li;
      }),
    );
    $('#project-list-empty').hidden = others.length > 0;
    $('#project-list-title').hidden = others.length === 0;
  }

  $('#projects-btn').addEventListener('click', () => {
    flush();
    if (current) current = store.get(current.id) || null;
    renderButton();
    renderSheet();
    sheet.showModal();
  });

  function commitRename() {
    const input = $('#project-rename');
    if (!current || input.value === current.name) return;
    flush();
    const renamed = store.rename(current.id, input.value);
    if (renamed) setCurrent(renamed);
    input.value = current?.name || '';
  }
  $('#project-rename').addEventListener('change', commitRename);
  sheet.addEventListener('close', commitRename);

  $('#project-save-form').addEventListener('submit', e => {
    e.preventDefault();
    try {
      saveAs($('#project-new-name').value);
      renderSheet();
    } catch (err) {
      app.status(err.message, 'bad');
    }
  });

  $('#project-close').addEventListener('click', () => {
    flush();
    // keep working on the same code, just not inside the project any more
    app.status(`Closed ${current.name}. Your code stays in the editor.`);
    setCurrent(null);
    app.saveScratch(app.editor.value);
    renderSheet();
  });

  /* ---------- GitHub ---------- */

  const dialog = $('#github-dialog');
  let mode = 'open';

  function showGithub(newMode) {
    mode = newMode;
    const linked = current?.github;
    $('#github-error').hidden = true;
    $('#github-title').textContent = mode === 'open' ? 'Open from GitHub' : 'Push to GitHub';
    $('#github-open-fields').hidden = mode !== 'open';
    $('#github-push-fields').hidden = mode !== 'push';
    $('#github-new-target').hidden = mode !== 'push' || Boolean(linked);
    $('#github-submit').textContent = mode === 'open' ? 'Open' : 'Push';
    if (mode === 'open') {
      $('#github-location').value = '';
    } else {
      const name = current?.name || $('#project-new-name').value.trim() || 'my sketch';
      $('#github-message').value = linked ? `Update ${name}` : `Add ${name}`;
      if (!linked) {
        $('#github-repo').value = remember.get('github-repo');
        $('#github-folder').value = slug(name);
        $('#github-branch').value = '';
        showTarget();
      } else {
        $('#github-target').textContent = `${linked.owner}/${linked.repo}/${linked.path} on ${linked.branch}`;
      }
    }
    $('#github-token-note').hidden = mode !== 'push' || Boolean(app.token());
    dialog.showModal();
  }

  function showTarget() {
    try {
      const path = sourcePath($('#github-folder').value, app.board().language);
      $('#github-target').textContent = `Saves as ${path}`;
    } catch {
      $('#github-target').textContent = '';
    }
  }
  $('#github-folder').addEventListener('input', showTarget);

  function fail(message) {
    const el = $('#github-error');
    el.textContent = message;
    el.hidden = false;
  }

  async function submitGithub() {
    const button = $('#github-submit');
    button.disabled = true;
    $('#github-error').hidden = true;
    try {
      if (mode === 'open') await openFromGithub();
      else await push();
      dialog.close();
      if (sheet.open) renderSheet();
    } catch (e) {
      fail(e.message);
    } finally {
      button.disabled = false;
    }
  }

  $('#github-form').addEventListener('submit', e => {
    e.preventDefault();
    if (e.submitter?.value === 'cancel') return dialog.close();
    submitGithub();
  });

  async function openFromGithub() {
    const location = parseGitHubLocation($('#github-location').value);
    if (!location) throw new Error('Paste a GitHub link, like github.com/you/repo/tree/main/blink, or type owner/repo/folder.');
    const file = await github().open(location);
    const language = /\.c$/i.test(file.path) ? 'c' : /\.s?v$/i.test(file.path) ? 'verilog' : 'arduino';
    const board = app.board();
    const boardId = board.language === language ? board.id : { c: 'pico', verilog: 'icebreaker', arduino: 'uno' }[language];
    const parts = file.path.split('/');
    const name = parts.length > 1 ? parts[parts.length - 2] : parts[0].replace(/\.\w+$/, '');
    flush();
    app.openBoard(boardId);
    const project = store.create({
      name,
      board: boardId,
      kind: app.kindOf(app.board()),
      language,
      code: file.text,
      github: { owner: file.owner, repo: file.repo, branch: file.branch, path: file.path, sha: file.sha, syncedHash: textHash(file.text) },
    });
    app.editor.value = file.text;
    setCurrent(project);
    app.status(`Opened ${file.owner}/${file.repo}/${file.path}`, 'ok');
    if (board.language !== language) {
      const what = { c: 'C for the Pico', verilog: 'Verilog', arduino: 'an Arduino sketch' }[language];
      app.log(`Switched to the ${app.board().name}, since ${file.path} is ${what}.`, 'dim');
    }
  }

  async function push() {
    if (!app.token()) throw new Error('Add a GitHub token in Settings first.');
    if (!current) {
      // unsaved code becomes a project named after the folder it's pushed to
      const folder = $('#github-folder').value.split('/').filter(Boolean).pop();
      sourcePath($('#github-folder').value, app.board().language); // checks the folder before saving anything
      saveAs($('#project-new-name').value.trim() || folder || 'Untitled');
    }
    flush();
    const gh = github();
    const code = app.editor.value;
    const message = $('#github-message').value.trim() || `Update ${current.name}`;
    let target = current.github;
    if (!target) {
      const repoText = $('#github-repo').value.trim();
      const where = parseGitHubLocation(repoText);
      if (!where) throw new Error('Type the repo as owner/repo, for example octocat/arduino-sketches.');
      const path = sourcePath($('#github-folder').value, current.language);
      const branch = $('#github-branch').value.trim() || (await gh.defaultBranch(where.owner, where.repo));
      const existing = await gh.shaOf(where.owner, where.repo, path, branch);
      if (existing) throw new Error(`There is already a file at ${path}. Pick another folder, or open that file from GitHub.`);
      remember.set('github-repo', `${where.owner}/${where.repo}`);
      target = { owner: where.owner, repo: where.repo, branch, path, sha: null };
    } else if (target.syncedHash === textHash(code)) {
      app.status('Nothing new to push', 'ok');
      return;
    }
    const sha = await gh.put(target.owner, target.repo, target.path, code, { branch: target.branch, sha: target.sha, message });
    const linked = { ...target, sha, syncedHash: textHash(code) };
    setCurrent(store.update(current.id, { github: linked, code }));
    app.status(`Pushed to ${target.owner}/${target.repo}`, 'ok');
    app.log(`Pushed ${target.path} to ${target.owner}/${target.repo} on ${target.branch}`, 'ok');
  }

  async function pull() {
    const target = current?.github;
    if (!target) return;
    flush();
    const file = await github().contents(target.owner, target.repo, target.path, target.branch);
    if (file.folder) throw new GitHubError(`${target.path} is a folder on GitHub now.`, 400);
    const localChanged = target.syncedHash !== textHash(app.editor.value);
    if (file.sha === target.sha) {
      app.status(localChanged ? 'GitHub has nothing newer. Your changes are not pushed yet.' : 'Already up to date', 'ok');
      return;
    }
    if (localChanged && !app.confirm('The file changed on GitHub, and you have changes here too. Replace yours with the version on GitHub?')) {
      return;
    }
    app.editor.value = file.text;
    setCurrent(store.update(current.id, { code: file.text, github: { ...target, sha: file.sha, syncedHash: textHash(file.text) } }));
    app.status('Pulled the latest from GitHub', 'ok');
  }

  $('#project-push').addEventListener('click', () => showGithub('push'));
  $('#project-push-new').addEventListener('click', () => showGithub('push'));
  $('#project-open-github').addEventListener('click', () => showGithub('open'));
  $('#project-pull').addEventListener('click', async () => {
    const button = $('#project-pull');
    button.disabled = true;
    try {
      await pull();
      renderSheet();
    } catch (e) {
      app.status(e.message, 'bad');
      app.log(e.message, 'bad');
    } finally {
      button.disabled = false;
    }
  });

  if (store.currentId && !current) store.currentId = null;
  renderButton();

  return {
    edited,
    boardChanged,
    flush,
    get current() {
      return current;
    },
  };
}
