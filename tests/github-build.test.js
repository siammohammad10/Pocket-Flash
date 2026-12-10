import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { GitHub } from '../web/js/github.js';
import { GitHubBuilder, WORKFLOW, WORKFLOW_PATH, MAX_CODE_BYTES } from '../web/js/github-build.js';
import { FakeGitHub } from './models/fake-github.js';

const REPO = 'octo/builds';

/** A GitHub model and a builder with a clock that only moves when the builder waits. */
function setup({ repo = {}, runner, onWait = () => {} } = {}) {
  const gh = new FakeGitHub({ repos: { [REPO]: { isPrivate: true, files: { 'README.md': '# builds\n' }, ...repo } } });
  // The runner: by default, builds succeed with a fake hex made from the code it was sent
  gh.onDispatch =
    runner ||
    (({ repo, run, inputs }) => {
      run.status = 'completed';
      run.conclusion = 'success';
      const code = Buffer.from(inputs.code, 'base64').toString();
      const result = { ok: true, filename: 'sketch.ino.hex', artifact: Buffer.from(`built ${inputs.board}: ${code}`).toString('base64'), log: 'Sketch uses 900 bytes' };
      repo.branches[`pocketflash-builds/${inputs.id}`] = { 'result.json': JSON.stringify(result) };
    });
  let clock = 0;
  const waits = [];
  const builder = new GitHubBuilder(new GitHub('good-token', gh.fetch), { owner: 'octo', repo: 'builds' }, {
    sleep: async ms => {
      waits.push(ms);
      clock += ms;
      onWait(waits.length);
    },
    now: () => clock,
  });
  return { gh, builder, repo: gh.repos[REPO], waits };
}

test('the workflow in the PocketFlash repo is the one the app installs', async () => {
  const inRepo = await readFile(new URL('../.github/workflows/pocketflash-build.yml', import.meta.url), 'utf8');
  assert.equal(inRepo, WORKFLOW);
});

test('adds the workflow, starts a build with the code and board, and returns the result', async () => {
  const { builder, repo } = setup();
  const statuses = [];
  const result = await builder.build('uno', 'void setup() {}\nvoid loop() {}\n', { onStatus: s => statuses.push(s) });

  assert.equal(repo.branches.main[WORKFLOW_PATH], WORKFLOW, 'workflow added');
  assert.equal(repo.dispatches.length, 1);
  const { ref, inputs } = repo.dispatches[0];
  assert.equal(ref, 'main');
  assert.equal(inputs.board, 'uno');
  assert.match(inputs.id, /^[a-z0-9]{8,40}$/, 'the id passes the workflow check');
  assert.equal(Buffer.from(inputs.code, 'base64').toString(), 'void setup() {}\nvoid loop() {}\n');

  assert.equal(result.ok, true);
  assert.equal(Buffer.from(result.artifact, 'base64').toString(), 'built uno: void setup() {}\nvoid loop() {}\n');
  assert.equal(result.log, 'Sketch uses 900 bytes');
  assert.ok(!Object.keys(repo.branches).some(b => b.startsWith('pocketflash-builds/')), 'the result branch is deleted');
  assert.ok(statuses.some(s => /Added the build workflow/.test(s)));
});

test('checks the workflow once, and leaves a current one alone', async () => {
  const { builder, repo, gh } = setup({ repo: { files: { [WORKFLOW_PATH]: WORKFLOW } } });
  await builder.build('uno', 'a');
  await builder.build('uno', 'b');
  assert.equal(repo.commits.length, 0, 'nothing committed');
  const workflowReads = gh.requests.filter(r => r.method === 'GET' && r.path.endsWith('pocketflash-build.yml'));
  assert.equal(workflowReads.length, 1);
  assert.equal(repo.dispatches.length, 2);
});

test('updates an old workflow', async () => {
  const { builder, repo } = setup({ repo: { files: { [WORKFLOW_PATH]: 'name: old\n' } } });
  await builder.build('uno', 'x');
  assert.equal(repo.branches.main[WORKFLOW_PATH], WORKFLOW);
  assert.equal(repo.commits[0].message, 'Update the PocketFlash build workflow');
});

test('waits for GitHub to pick up a workflow that was just added', async () => {
  const { builder, repo } = setup({ repo: { notReadyFor: 2 } });
  const result = await builder.build('uno', 'x');
  assert.equal(result.ok, true);
  assert.equal(repo.dispatches.length, 1);
});

test('passes compile errors back like the build server does', async () => {
  const { builder } = setup({
    runner: ({ repo, run, inputs }) => {
      run.status = 'completed';
      run.conclusion = 'success';
      repo.branches[`pocketflash-builds/${inputs.id}`] = {
        'result.json': JSON.stringify({ ok: false, error: "The code didn't compile.", log: "sketch.ino:2:1: error: expected ';'" }),
      };
    },
  });
  const result = await builder.build('uno', 'x');
  assert.equal(result.ok, false);
  assert.match(result.log, /sketch\.ino:2:1/);
});

test('waits through polls until the result shows up, and says when it starts building', async () => {
  let run;
  let inputs;
  const { builder, repo } = setup({
    runner: d => ({ run, inputs } = d),
    // the run starts after 4 polls and the result lands after 8
    onWait: n => {
      if (n === 4) run.status = 'in_progress';
      if (n === 8) {
        repo.branches[`pocketflash-builds/${inputs.id}`] = { 'result.json': JSON.stringify({ ok: true, filename: 'a.hex', artifact: 'AA==', log: '' }) };
      }
    },
  });
  const statuses = [];
  const result = await builder.build('uno', 'x', { onStatus: s => statuses.push(s) });
  assert.equal(result.ok, true);
  assert.ok(statuses.includes('Building on GitHub'));
});

test('reports a run that failed, with its link', async () => {
  const { builder } = setup({
    runner: ({ run }) => {
      run.status = 'completed';
      run.conclusion = 'failure';
    },
  });
  const result = await builder.build('uno', 'x');
  assert.equal(result.ok, false);
  assert.match(result.error, /stopped \(failure\).*github\.com\/octo\/builds\/actions\/runs\/1/);
});

test('gives up after the time limit', async () => {
  const { builder } = setup({ runner: () => {} });
  const result = await builder.build('uno', 'x', { timeoutMs: 60000 });
  assert.equal(result.ok, false);
  assert.match(result.error, /didn't finish the build in 1 minutes/);
});

test('explains a token without the Workflows permission', async () => {
  const { builder } = setup({ repo: { workflows: false } });
  await assert.rejects(builder.build('uno', 'x'), /give it "Workflows: read and write"/);
});

test('explains a token without the Actions permission', async () => {
  const { builder } = setup({ repo: { actions: false, files: { [WORKFLOW_PATH]: WORKFLOW } } });
  await assert.rejects(builder.build('uno', 'x'), /give it "Actions: read and write"/);
});

test('refuses code too long to send to GitHub', async () => {
  const { builder, repo } = setup();
  const result = await builder.build('uno', 'x'.repeat(MAX_CODE_BYTES + 1));
  assert.equal(result.ok, false);
  assert.match(result.error, /too long to build on GitHub/);
  assert.equal(repo.dispatches.length, 0);
});

test("explains a repo it can't find, naming it", async () => {
  const { builder } = setup();
  builder.repo = 'pocketflash-buidls';
  await assert.rejects(builder.build('uno', 'x'), /couldn't find octo\/pocketflash-buidls\. Check that "Build with GitHub".*Repository access/);
});
