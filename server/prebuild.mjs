// Builds every example for every board on a running build server, so the app can flash examples without one.
// Usage: node server/prebuild.mjs http://localhost:8080 <out-folder>
//
// Writes <out>/index.json, { boards: { uno: { "<textHash of the code>": { file, filename } } } }, and the files
// it points to, named after the code's hash so a file only changes when its example does.
// The Pages workflow publishes the folder as prebuilt/ next to the app.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { BOARDS, examplesFor } from '../web/js/boards.js';
import { EXAMPLES, exampleCode } from '../web/js/examples.js';
import { textHash } from '../web/js/projects.js';

const [server = 'http://localhost:8080', out = 'prebuilt'] = process.argv.slice(2);
const CONCURRENT = 3;

const jobs = BOARDS.flatMap(board => EXAMPLES[examplesFor(board)].map(example => ({ board, example })));
const index = { boards: {} };
let failed = 0;

async function buildOne({ board, example }) {
  const code = exampleCode(example, board);
  const started = Date.now();
  const res = await fetch(server + '/build', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ board: board.id, code }),
  });
  const r = await res.json();
  if (!r.ok) {
    failed++;
    console.log(`FAIL ${board.id}: ${example.name}\n${r.error || ''}\n${r.log || ''}`);
    return;
  }
  const hash = textHash(code);
  const file = `${board.id}/${hash.replace(':', '-')}${path.extname(r.filename)}`;
  await mkdir(path.join(out, board.id), { recursive: true });
  await writeFile(path.join(out, file), Buffer.from(r.artifact, 'base64'));
  (index.boards[board.id] ||= {})[hash] = { file, filename: r.filename };
  console.log(`ok   ${board.id}: ${example.name} (${Date.now() - started} ms)`);
}

const queue = [...jobs];
await Promise.all(
  Array.from({ length: CONCURRENT }, async () => {
    while (queue.length) await buildOne(queue.shift());
  }),
);
await writeFile(path.join(out, 'index.json'), JSON.stringify(index));
console.log(`${jobs.length - failed} of ${jobs.length} examples built`);
process.exit(failed ? 1 : 0);
