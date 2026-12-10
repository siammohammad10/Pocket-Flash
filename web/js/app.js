// PocketFlash: the page's behavior. Picks a board, edits code, builds it on the server,
// flashes it over USB, and runs a serial monitor.

import { BOARDS, boardById, examplesFor } from './boards.js';
import { EXAMPLES, exampleCode } from './examples.js';
import { Editor } from './editor.js';
import { setupProjects } from './projects-ui.js';
import { GitHub, parseGitHubLocation } from './github.js';
import { GitHubBuilder } from './github-build.js';
import { buildOnServer, BuildError, findPrebuilt, fromBuildResult } from './build.js';
import { parseIntelHex } from './flash/intelhex.js';
import { flashStk500v1 } from './flash/stk500v1.js';
import { flashStk500v2 } from './flash/stk500v2.js';
import { flashEsp32 } from './flash/esp32.js';
import { flashIce40 } from './flash/iceprog.js';
import { flashMsp430 } from './flash/msp430bsl.js';
import { flashUf2 } from './flash/picoboot.js';
import { openSerial, openPicoboot, openMpsse, rebootPicoIntoBootsel, serialMethod, hasWebUsb, hasWebSerial, isAndroid, cancelled } from './usb/connect.js';

const $ = sel => document.querySelector(sel);
const app = $('.app');

/* ---------- Settings, kept in this browser ---------- */

const store = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem('pocketflash.' + key);
      return v === null ? fallback : v;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem('pocketflash.' + key, value);
    } catch {
      // private browsing: settings just won't stick
    }
  },
};

const settings = {
  get server() {
    return store.get('server', '');
  },
  get method() {
    return store.get('method', 'auto');
  },
  get token() {
    return store.get('github-token', '');
  },
  get buildsRepo() {
    return store.get('builds-repo', '');
  },
};

let board = boardById(store.get('board', 'uno'));
let artifact = null; // { board, bytes, filename, codeHash }
let monitor = null; // an open serial connection for the monitor
let busy = false;

/* ---------- Output ---------- */

const logEl = $('#log');
function log(text, kind = '') {
  const line = document.createElement('span');
  if (kind) line.className = kind;
  line.textContent = text.endsWith('\n') ? text : text + '\n';
  logEl.append(line);
  logEl.scrollTop = logEl.scrollHeight;
  if (app.dataset.tab !== 'output' && window.innerWidth < 900) $('#output-dot').hidden = false;
}

function status(text, kind = '') {
  const el = $('#status');
  el.textContent = text;
  el.className = 'status ' + kind;
}

function progress(fraction, label) {
  const box = $('#progress');
  if (fraction === null) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  $('#progress-bar').style.width = `${Math.round(fraction * 100)}%`;
  $('#progress-label').textContent = `${label} ${Math.round(fraction * 100)}%`;
}

function setBusy(on) {
  busy = on;
  app.classList.toggle('busy', on);
}

/* ---------- Tabs ---------- */

function showTab(tab) {
  app.dataset.tab = tab;
  document.querySelectorAll('.tabs [role=tab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
  if (tab === 'output') $('#output-dot').hidden = true;
  if (tab === 'output' || tab === 'monitor') showSide(tab);
}

function showSide(side) {
  $('.pane-side').dataset.side = side;
  document.querySelectorAll('.side-tabs [role=tab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === side)));
}

document.querySelectorAll('.tabs [role=tab]').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
document.querySelectorAll('.side-tabs [role=tab]').forEach(b => b.addEventListener('click', () => showSide(b.dataset.tab)));
showSide('output');

/* ---------- Boards and code ---------- */

const boardSelect = $('#board');
boardSelect.innerHTML = BOARDS.map(b => `<option value="${b.id}">${b.name}</option>`).join('');

const editor = new Editor($('#editor'), {
  onChange: value => saveCode(value),
});

/** Code goes into the open project, or with none open, into this browser's scratch copy for the board's kind. */
function saveCode(value) {
  if (!projects?.edited(value)) saveScratch(value);
}
function saveScratch(value) {
  store.set('code.' + examplesFor(board), value);
}
let projects = null;

function codeHash(text) {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (Math.imul(h, 31) + text.charCodeAt(i)) | 0;
  return `${board.id}:${h}:${text.length}`;
}

/** `fromProject` means a project is choosing the board and will put its own code in the editor. */
function selectBoard(id, { fromProject = false } = {}) {
  const previous = board;
  const previousKind = examplesFor(board);
  // an untouched example written for the previous board, to redo with this board's pins
  const example = fromProject ? null : EXAMPLES[previousKind].find(e => exampleCode(e, previous) === editor.value);
  board = boardById(id);
  const kind = examplesFor(board);
  boardSelect.value = board.id;
  store.set('board', board.id);
  $('#hint').textContent = board.connect;
  $('#lang').textContent = { arduino: 'Arduino sketch', c: 'C with the Pico SDK', verilog: 'Verilog, top module "top"', msp430: 'C with msp430-gcc' }[
    board.language
  ];
  $('#baud').value = String(board.monitorBaud);
  const examples = EXAMPLES[kind];
  $('#examples').innerHTML =
    '<option value="">Examples…</option>' + examples.map((e, i) => `<option value="${i}">${e.name}</option>`).join('');
  const kept = fromProject || (projects ? projects.boardChanged(board) : false);
  if (!kept && (previousKind !== kind || !editor.value)) {
    editor.value = store.get('code.' + kind, exampleCode(examples[0], board));
  } else if (example && previousKind === kind && exampleCode(example, board) !== editor.value) {
    editor.value = exampleCode(example, board);
    saveCode(editor.value);
  }
  $('#flash-file-input').accept = board.fileTypes.join(',');
}

boardSelect.addEventListener('change', () => selectBoard(boardSelect.value));
selectBoard(board.id);
editor.value = store.get('code.' + examplesFor(board), exampleCode(EXAMPLES[examplesFor(board)][0], board));

projects = setupProjects({
  editor,
  board: () => board,
  boardName: id => boardById(id).name,
  kindOf: examplesFor,
  openBoard: id => selectBoard(id, { fromProject: true }),
  saveScratch,
  token: () => settings.token,
  status,
  log,
  confirm: text => confirm(text),
});
if (projects.current) {
  selectBoard(projects.current.board, { fromProject: true });
  editor.value = projects.current.code;
}

$('#examples').addEventListener('change', e => {
  const kind = examplesFor(board);
  const example = EXAMPLES[kind][e.target.value];
  e.target.value = '';
  if (!example) return;
  // any board's version of an example counts, so switching between ESP32 boards doesn't ask every time
  const isExample = EXAMPLES[kind].some(x => BOARDS.some(b => examplesFor(b) === kind && exampleCode(x, b) === editor.value));
  const where = projects?.current ? ` in ${projects.current.name}` : '';
  if (!isExample && editor.value.trim() && !confirm(`Replace your code${where} with the "${example.name}" example?`)) return;
  editor.value = exampleCode(example, board);
  saveCode(editor.value);
});

$('#save-code').addEventListener('click', () => {
  const base = projects?.current ? projects.current.name.replace(/[^A-Za-z0-9_.-]+/g, '_') : 'sketch';
  const ext = { arduino: 'ino', verilog: 'v', c: 'c', msp430: 'c' }[board.language];
  const name = projects?.current ? `${base}.${ext}` : { arduino: 'sketch.ino', verilog: 'top.v', c: 'main.c', msp430: 'main.c' }[board.language];
  const url = URL.createObjectURL(new Blob([editor.value], { type: 'text/plain' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

$('#open-code').addEventListener('click', () => $('#open-code-input').click());
$('#open-code-input').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  editor.value = await file.text();
  saveCode(editor.value);
});

/* ---------- Building ---------- */

let githubBuilder = null; // kept between builds, so the workflow is only checked once

/** Gets a file to flash for this code: an example built ahead of time, the build server, or GitHub. */
async function compile(code) {
  const prebuilt = await findPrebuilt(board, code);
  if (prebuilt) {
    log('This example was built ahead of time, so it flashes right away.', 'dim');
    return prebuilt;
  }
  if (settings.server) return buildOnServer(settings.server, board, code);
  if (settings.buildsRepo) {
    const location = parseGitHubLocation(settings.buildsRepo);
    if (!location) throw new BuildError(`"${settings.buildsRepo}" isn't a GitHub repo. In Settings, write it as your-name/repo-name.`);
    if (!settings.token) throw new BuildError('Building on GitHub needs a GitHub token. Add one in Settings.');
    const key = `${location.owner}/${location.repo}:${settings.token}`;
    if (githubBuilder?.key !== key) githubBuilder = Object.assign(new GitHubBuilder(new GitHub(settings.token), location), { key });
    log(`Building on GitHub in ${githubBuilder.name}. This takes one to three minutes.`, 'dim');
    let result;
    try {
      result = await githubBuilder.build(board.id, code, {
        onStatus: text => {
          log(text, 'dim');
          status(text + '…');
        },
      });
    } catch (e) {
      if (e.name === 'GitHubError') throw new BuildError(e.message);
      throw e;
    }
    return fromBuildResult(result, 'The build on GitHub failed.');
  }
  throw new BuildError(
    'Nothing is set up to build your own code yet. The examples flash without building. ' +
      'For your own code, turn on building with GitHub in Settings (free), or add a build server.',
  );
}

async function build() {
  const code = editor.value;
  status('Building…');
  log(`Building for the ${board.name}`, 'dim');
  progress(null);
  const started = performance.now();
  try {
    const result = await compile(code);
    if (result.log.trim()) log(result.log.trim(), 'dim');
    artifact = { board: board.id, bytes: result.bytes, filename: result.filename, codeHash: codeHash(code) };
    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    log(`Built ${result.filename} (${result.bytes.length} bytes) in ${seconds} s`, 'ok');
    status('Built', 'ok');
    return artifact;
  } catch (e) {
    if (e instanceof BuildError) {
      if (e.log) log(e.log.trim());
      log(e.message, 'bad');
      status('Build failed', 'bad');
      showTab('output');
      return null;
    }
    throw e;
  }
}

$('#build-btn').addEventListener('click', async () => {
  if (busy) return;
  setBusy(true);
  try {
    await build();
  } catch (e) {
    log(e.message, 'bad');
    status('Build failed', 'bad');
  } finally {
    setBusy(false);
  }
});

/* ---------- Connecting ---------- */

/**
 * Asks the user to plug in the board and tap a button. Choosing a USB device needs a fresh tap,
 * and a build can take longer than the browser lets a tap count for.
 */
function askToChoose(text) {
  const dialog = $('#choose-dialog');
  $('#choose-text').textContent = text;
  return new Promise(resolve => {
    const onChoose = e => {
      e.preventDefault();
      cleanup();
      dialog.close();
      resolve(true);
    };
    const onClose = () => {
      cleanup();
      resolve(false);
    };
    const cleanup = () => {
      $('#choose-btn').removeEventListener('click', onChoose);
      dialog.removeEventListener('close', onClose);
    };
    $('#choose-btn').addEventListener('click', onChoose);
    dialog.addEventListener('close', onClose);
    dialog.showModal();
  });
}

/** Opens the board: first a device this site already knows, otherwise it asks. */
async function connectForFlash() {
  const method = serialMethod(settings.method);
  const open = ask =>
    board.method === 'picoboot'
      ? openPicoboot({ ask })
      : board.method === 'iceprog'
        ? openMpsse({ ask })
        : board.method === 'msp430bsl'
          ? // the bootloader is reached through a separate adapter, never the LaunchPad's own USB (TI, 0x2047)
            openSerial({ baudRate: 9600, parity: 'even', method, ask, avoidVendors: [0x2047] })
          : openSerial({ baudRate: board.baud, method, ask });
  let conn = await open(false);
  if (conn) return conn;
  if (board.method === 'picoboot') {
    // A Pico running a program from PocketFlash can be restarted into BOOTSEL without touching the button.
    conn = await rebootPicoIntoBootsel({ log: t => log(t) });
    if (conn) return conn;
  }
  const text =
    board.method === 'picoboot'
      ? 'Hold BOOTSEL on the Pico while you plug it in, then tap Choose board and pick "RP2 Boot".'
      : board.method === 'msp430bsl'
        ? 'Plug in the USB-serial adapter wired to the MSP430, then tap Choose board and pick the adapter (not the LaunchPad).'
        : `Plug in the ${board.name}, then tap Choose board and pick it from the list.`;
  if (!(await askToChoose(text))) return null;
  conn = await open(true);
  return conn;
}

/* ---------- Flashing ---------- */

async function flash(bytes, filename) {
  if (monitor) await closeMonitor('Monitor closed so the board can be flashed.');
  let conn;
  try {
    conn = await connectForFlash();
  } catch (e) {
    if (cancelled(e)) {
      status('No board chosen');
      return false;
    }
    throw e;
  }
  if (!conn) {
    status('No board chosen');
    return false;
  }

  log(`Flashing ${filename} to the ${board.name}`, 'dim');
  status('Flashing…');
  const onProgress = (fraction, label) => progress(fraction, label);
  try {
    const opts = { onProgress, log: t => log(t) };
    if (board.method === 'stk500v1' || board.method === 'stk500v2') {
      const text = new TextDecoder().decode(bytes);
      const { data } = parseIntelHex(text, { maxSize: 256 * 1024 });
      await (board.method === 'stk500v1' ? flashStk500v1 : flashStk500v2)(conn, data, board, opts);
    } else if (board.method === 'msp430bsl') {
      if (conn.usbIds?.vendorId === 0x2047) {
        throw new Error("That's the LaunchPad's own USB port, which can't start the MSP430's bootloader. Choose the USB-serial adapter instead.");
      }
      const { segments } = parseIntelHex(new TextDecoder().decode(bytes), { maxSize: 0x100000 });
      await flashMsp430(conn, segments, board, opts);
    } else if (board.method === 'esp32') {
      await flashEsp32(conn, bytes, board, opts);
    } else if (board.method === 'iceprog') {
      await flashIce40(conn, bytes, board, opts);
    } else {
      await flashUf2(conn, bytes, opts);
    }
    log('Flashed and checked', 'ok');
    status('Flashed', 'ok');
    if (board.method === 'picoboot') log('The Pico restarted. To see its output, open the Monitor tab and tap Connect.', 'dim');
    if (board.method === 'esp32') log(`To see its output, open the Monitor tab and connect at ${board.monitorBaud} baud.`, 'dim');
    return true;
  } finally {
    progress(null);
    await conn.close();
  }
}

async function run(task) {
  if (busy) return;
  setBusy(true);
  try {
    await task();
  } catch (e) {
    if (cancelled(e)) status('No board chosen');
    else {
      log(e.message, 'bad');
      status(e.name === 'TimeoutError' ? 'The board stopped answering' : 'Something went wrong', 'bad');
      showTab('output');
    }
  } finally {
    setBusy(false);
    progress(null);
  }
}

$('#flash-btn').addEventListener('click', () =>
  run(async () => {
    let current = artifact && artifact.board === board.id && artifact.codeHash === codeHash(editor.value) ? artifact : null;
    if (!current) current = await build();
    if (current) await flash(current.bytes, current.filename);
  }),
);

$('#flash-file').addEventListener('click', () => $('#flash-file-input').click());
$('#flash-file-input').addEventListener('change', e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  run(async () => {
    const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
    if (!board.fileTypes.includes(ext)) {
      throw new Error(`The ${board.name} takes ${board.fileTypes.join(' or ')} files, and this is ${ext || 'an unknown type'}.`);
    }
    await flash(new Uint8Array(await file.arrayBuffer()), file.name);
  });
});

$('#clear-log').addEventListener('click', () => (logEl.textContent = ''));

/* ---------- Serial monitor ---------- */

const monitorOut = $('#monitor-out');
const decoder = new TextDecoder();
const MAX_MONITOR = 200000;

function appendMonitor(text) {
  const atBottom = monitorOut.scrollHeight - monitorOut.scrollTop - monitorOut.clientHeight < 30;
  monitorOut.textContent += text;
  if (monitorOut.textContent.length > MAX_MONITOR) monitorOut.textContent = monitorOut.textContent.slice(-MAX_MONITOR / 2);
  if (atBottom) monitorOut.scrollTop = monitorOut.scrollHeight;
}

function setMonitorUi(connected) {
  $('#monitor-connect').textContent = connected ? 'Disconnect' : 'Connect';
  $('#monitor-input').disabled = !connected;
  $('#monitor-send-btn').disabled = !connected;
}

async function closeMonitor(note) {
  if (!monitor) return;
  const conn = monitor;
  monitor = null;
  conn.stopListening?.();
  await conn.close();
  setMonitorUi(false);
  if (note) appendMonitor(`\n[${note}]\n`);
}

$('#monitor-connect').addEventListener('click', async () => {
  if (monitor) {
    await closeMonitor('Disconnected');
    return;
  }
  try {
    const baudRate = Number($('#baud').value);
    // A running Pico shows up as a USB serial device, not in BOOTSEL mode, so this is the same for every board.
    const conn = await openSerial({ baudRate, method: serialMethod(settings.method), ask: true });
    if (!conn) return;
    monitor = conn;
    conn.stopListening = conn.queue.listen(bytes => appendMonitor(decoder.decode(bytes, { stream: true })));
    setMonitorUi(true);
    appendMonitor(`[Connected to ${conn.label} at ${baudRate} baud]\n`);
    watchDisconnect(conn);
  } catch (e) {
    if (!cancelled(e)) appendMonitor(`\n[${e.message}]\n`);
  }
});

function watchDisconnect(conn) {
  // the queue rejects reads once the device is gone; poll it lightly
  const timer = setInterval(() => {
    if (monitor !== conn) return clearInterval(timer);
    if (conn.queue.error) {
      clearInterval(timer);
      monitor = null;
      setMonitorUi(false);
      appendMonitor('\n[The board was disconnected]\n');
    }
    conn.queue.clear(); // the monitor reads through its listener, so drop the copy the queue keeps
  }, 1000);
}

$('#baud').addEventListener('change', async () => {
  if (!monitor) return;
  await closeMonitor(`Reconnect to use ${$('#baud').value} baud`);
});

$('#monitor-send').addEventListener('submit', async e => {
  e.preventDefault();
  if (!monitor) return;
  const input = $('#monitor-input');
  const ending = $('#line-ending').value.replace('\\n', '\n').replace('\\r', '\r');
  await monitor.write(new TextEncoder().encode(input.value + ending));
  input.value = '';
});

$('#monitor-clear').addEventListener('click', () => (monitorOut.textContent = ''));

/* ---------- Settings dialog ---------- */

$('#settings-btn').addEventListener('click', () => {
  $('#server-url').value = settings.server;
  $('#serial-method').value = settings.method;
  $('#github-token').value = settings.token;
  $('#builds-repo').value = settings.buildsRepo;
  $('#settings').showModal();
});
$('#settings').addEventListener('close', () => {
  if ($('#settings').returnValue !== 'save') return;
  store.set('server', $('#server-url').value.trim());
  store.set('method', $('#serial-method').value);
  store.set('builds-repo', $('#builds-repo').value.trim());
  const token = $('#github-token').value.trim();
  const tokenChanged = token !== settings.token;
  store.set('github-token', token);
  status('Settings saved');
  checkSupport();
  if (token && tokenChanged) {
    new GitHub(token)
      .login()
      .then(login => status(`Settings saved. Signed in to GitHub as ${login}`, 'ok'))
      .catch(e => status(e.message, 'bad'));
  }
});

/* ---------- Browser support ---------- */

function checkSupport() {
  const notice = $('#notice');
  notice.hidden = true;
  if (!hasWebUsb() && !hasWebSerial()) {
    notice.hidden = false;
    notice.textContent =
      "This browser can't talk to USB devices, so you can write and build code here but not flash it. " +
      'Use Chrome on Android, or Chrome or Edge on a computer. Safari and iPhones don\'t support it.';
  } else if (!settings.server && !settings.buildsRepo) {
    notice.hidden = false;
    notice.textContent =
      'The examples flash right away. To build your own code, turn on building with GitHub in Settings. It\'s free and takes a few minutes to set up.';
  }
  if (isAndroid() && !hasWebUsb()) notice.textContent += ' Update Chrome to get WebUSB.';
}
checkSupport();

/* ---------- Offline ---------- */

// The service worker keeps the app's files so it opens without a connection, and lets it be installed.
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {
    // not available here (a private window, or opened as a file); the app works the same online
  });
}
