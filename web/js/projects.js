// Saved projects: a name, a board and its code, kept in this browser's storage.
// A project can be linked to a file on GitHub (see github.js).
//
//   { id, name, board, kind, language, code, updated, github: null | { owner, repo, branch, path, sha, syncedHash } }
//
// `language` is what the code is written in ('arduino', 'c' for the Pico SDK, 'msp430' or 'verilog'), so a project can move between boards that
// share it, such as an Uno and an ESP32. `kind` is the board's set of examples ('arduino', 'esp32', 'c').

const KEY = 'pocketflash.projects';
const CURRENT = 'pocketflash.current-project';

/** A short hash of some text, to tell whether code changed since it was last synced. */
export function textHash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return `${(h >>> 0).toString(16)}:${text.length}`;
}

/** A folder name made from a project name: "My blink test!" -> "my-blink-test". */
export function slug(name) {
  const s = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return s || 'project';
}

/** Where a project's code goes in a repo folder. The Arduino IDE wants a sketch's folder and .ino to share a name. */
export function sourcePath(folder, language) {
  const clean = folder
    .split('/')
    .map(part => part.trim().replace(/[^A-Za-z0-9_.-]/g, '-'))
    .filter(part => part && part !== '.' && part !== '..')
    .join('/');
  if (!clean) throw new Error('Pick a folder name for the project.');
  if (language === 'c' || language === 'msp430') return `${clean}/main.c`;
  if (language === 'verilog') return `${clean}/top.v`;
  return `${clean}/${clean.split('/').pop()}.ino`;
}

export class ProjectStore {
  constructor(storage = globalThis.localStorage) {
    this.storage = storage;
  }

  read() {
    try {
      const all = JSON.parse(this.storage.getItem(KEY) || '{}');
      return all && typeof all === 'object' ? all : {};
    } catch {
      return {};
    }
  }

  write(all) {
    try {
      this.storage.setItem(KEY, JSON.stringify(all));
      return true;
    } catch {
      return false; // storage full or blocked
    }
  }

  /** Newest first. */
  list() {
    return Object.values(this.read()).sort((a, b) => b.updated - a.updated);
  }

  get(id) {
    return this.read()[id] || null;
  }

  create({ name, board, kind, language, code, github = null }) {
    const all = this.read();
    const id = `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const project = { id, name: this.uniqueName(name, all), board, kind, language, code, updated: Date.now(), github };
    all[id] = project;
    if (!this.write(all)) throw new Error("The browser's storage is full, so the project wasn't saved.");
    return project;
  }

  /** Saves changes to a project. Returns the updated project, or null if it no longer exists. */
  update(id, changes) {
    const all = this.read();
    if (!all[id]) return null;
    all[id] = { ...all[id], ...changes, id, updated: Date.now() };
    if (!this.write(all)) throw new Error("The browser's storage is full, so the change wasn't saved.");
    return all[id];
  }

  rename(id, name) {
    const all = this.read();
    if (!all[id]) return null;
    const others = Object.fromEntries(Object.entries(all).filter(([k]) => k !== id));
    return this.update(id, { name: this.uniqueName(name.trim() || all[id].name, others) });
  }

  remove(id) {
    const all = this.read();
    delete all[id];
    this.write(all);
    if (this.currentId === id) this.currentId = null;
  }

  uniqueName(name, all = this.read()) {
    const taken = new Set(Object.values(all).map(p => p.name.toLowerCase()));
    if (!taken.has(name.toLowerCase())) return name;
    for (let n = 2; ; n++) if (!taken.has(`${name} ${n}`.toLowerCase())) return `${name} ${n}`;
  }

  get currentId() {
    try {
      return this.storage.getItem(CURRENT) || null;
    } catch {
      return null;
    }
  }

  set currentId(id) {
    try {
      if (id) this.storage.setItem(CURRENT, id);
      else this.storage.removeItem(CURRENT);
    } catch {
      // nothing to do: the open project just won't be remembered
    }
  }
}
