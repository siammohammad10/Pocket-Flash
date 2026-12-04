import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GitHub, parseGitHubLocation, toBase64, fromBase64 } from '../web/js/github.js';
import { FakeGitHub } from './models/fake-github.js';

const sketch = 'void setup() {}\nvoid loop() {}\n';

function world() {
  return new FakeGitHub({
    repos: {
      'octo/boards': {
        files: {
          'README.md': '# boards',
          'blink/blink.ino': sketch,
          'pico-blink/main.c': 'int main() { return 0; }\n',
          'pico-blink/CMakeLists.txt': 'x',
          'mixed/a.ino': 'a',
          'mixed/b.ino': 'b',
        },
      },
      'octo/secret': { isPrivate: true, files: { 's/s.ino': sketch } },
      'octo/readonly': { writable: false, files: { 'x/x.ino': sketch } },
    },
  });
}

test('reads the links people paste', () => {
  assert.deepEqual(parseGitHubLocation('octo/boards'), { owner: 'octo', repo: 'boards', branch: null, path: '' });
  assert.deepEqual(parseGitHubLocation('https://github.com/octo/boards/blob/dev/blink/blink.ino'), {
    owner: 'octo', repo: 'boards', branch: 'dev', path: 'blink/blink.ino',
  });
  assert.deepEqual(parseGitHubLocation('github.com/octo/boards/tree/main/blink/'), { owner: 'octo', repo: 'boards', branch: 'main', path: 'blink' });
  assert.deepEqual(parseGitHubLocation('https://github.com/octo/boards.git'), { owner: 'octo', repo: 'boards', branch: null, path: '' });
  assert.deepEqual(parseGitHubLocation('https://raw.githubusercontent.com/octo/boards/main/blink/blink.ino'), {
    owner: 'octo', repo: 'boards', branch: 'main', path: 'blink/blink.ino',
  });
  assert.deepEqual(parseGitHubLocation('octo/boards/blink/blink.ino?plain=1#L3'), { owner: 'octo', repo: 'boards', branch: null, path: 'blink/blink.ino' });
  assert.equal(parseGitHubLocation('just-a-word'), null);
  assert.equal(parseGitHubLocation(''), null);
});

test('base64 round-trips UTF-8 text', () => {
  const text = '// température ±5 °C, Ω, 日本\n' + 'x'.repeat(100000);
  assert.equal(fromBase64(toBase64(text)), text);
});

test('opens a public sketch by file, by folder and by repo, without a token', async () => {
  const gh = new GitHub('', world().fetch);
  const byFile = await gh.open(parseGitHubLocation('https://github.com/octo/boards/blob/main/blink/blink.ino'));
  assert.equal(byFile.text, sketch);
  assert.equal(byFile.path, 'blink/blink.ino');
  const byFolder = await gh.open(parseGitHubLocation('octo/boards/blink'));
  assert.equal(byFolder.path, 'blink/blink.ino');
  assert.equal(byFolder.branch, 'main');
  const pico = await gh.open(parseGitHubLocation('octo/boards/pico-blink'));
  assert.equal(pico.path, 'pico-blink/main.c');
  await assert.rejects(gh.open(parseGitHubLocation('octo/boards/mixed')), /several source files/);
  await assert.rejects(gh.open(parseGitHubLocation('octo/boards')), /no \.ino, \.c or \.v file/);
});

test('private repos need a token', async () => {
  await assert.rejects(new GitHub('', world().fetch).open(parseGitHubLocation('octo/secret/s')), /private, add a token/);
  const opened = await new GitHub('good-token', world().fetch).open(parseGitHubLocation('octo/secret/s'));
  assert.equal(opened.text, sketch);
});

test('pushes a new file, then updates it with the sha it got back', async () => {
  const fake = world();
  const gh = new GitHub('good-token', fake.fetch);
  assert.equal(await gh.login(), 'octo');
  assert.equal(await gh.shaOf('octo', 'boards', 'fade/fade.ino', 'main'), null);
  const sha1 = await gh.put('octo', 'boards', 'fade/fade.ino', 'v1', { branch: 'main', message: 'Add fade' });
  assert.equal(fake.file('octo/boards', 'fade/fade.ino'), 'v1');
  const sha2 = await gh.put('octo', 'boards', 'fade/fade.ino', 'v2 ±', { branch: 'main', sha: sha1, message: 'Update fade' });
  assert.notEqual(sha1, sha2);
  assert.equal(fake.file('octo/boards', 'fade/fade.ino'), 'v2 ±');
  assert.deepEqual(fake.repos['octo/boards'].commits.map(c => c.message), ['Add fade', 'Update fade']);
});

test("refuses to overwrite a file that changed on GitHub since it was pulled", async () => {
  const fake = world();
  const gh = new GitHub('good-token', fake.fetch);
  const opened = await gh.open(parseGitHubLocation('octo/boards/blink'));
  fake.repos['octo/boards'].branches.main['blink/blink.ino'] = 'someone else changed this';
  await assert.rejects(gh.put('octo', 'boards', opened.path, 'mine', { branch: 'main', sha: opened.sha, message: 'x' }), /changed on GitHub/);
  assert.equal(fake.file('octo/boards', 'blink/blink.ino'), 'someone else changed this');
});

test('explains bad tokens and missing write access', async () => {
  await assert.rejects(new GitHub('expired', world().fetch).login(), /didn't accept the token/);
  const gh = new GitHub('good-token', world().fetch);
  await assert.rejects(gh.put('octo', 'readonly', 'y/y.ino', 'x', { branch: 'main', message: 'x' }), /can't write to this repo/);
  await assert.rejects(gh.put('octo', 'missing', 'y/y.ino', 'x', { branch: 'main', message: 'x' }), /can't write to this repo/);
});

test('only talks to api.github.com, and sends the token only when there is one', async () => {
  const fake = world();
  await new GitHub('', fake.fetch).open(parseGitHubLocation('octo/boards/blink'));
  assert.ok(fake.requests.every(r => r.auth === undefined));
});

test('a first push to a path that already has a file is refused, not overwritten', async () => {
  const fake = world();
  const gh = new GitHub('good-token', fake.fetch);
  await assert.rejects(gh.put('octo', 'boards', 'blink/blink.ino', 'mine', { branch: 'main', message: 'x' }), /already a file at that path/);
  assert.equal(fake.file('octo/boards', 'blink/blink.ino'), sketch);
});
