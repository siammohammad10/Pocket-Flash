import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const web = new URL('../web/', import.meta.url).pathname;

async function allFiles(dir, prefix = '') {
  const out = [];
  for (const entry of await readdir(path.join(dir, prefix), { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...(await allFiles(dir, rel)));
    else out.push(rel);
  }
  return out;
}

test('the service worker keeps every file the app needs offline', async () => {
  const sw = await readFile(path.join(web, 'sw.js'), 'utf8');
  const listed = [...sw.match(/const FILES = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
  const files = (await allFiles(web)).filter(f => f !== 'sw.js');
  for (const f of files) assert.ok(listed.includes(f), `sw.js doesn't list ${f}`);
  for (const f of listed) if (f !== './') assert.ok(files.includes(f), `sw.js lists ${f}, which doesn't exist`);
});

test('the manifest points at icons that exist', async () => {
  const manifest = JSON.parse(await readFile(path.join(web, 'manifest.webmanifest'), 'utf8'));
  const files = await allFiles(web);
  for (const icon of manifest.icons) assert.ok(files.includes(icon.src), icon.src);
  assert.ok(manifest.icons.some(i => i.sizes === '512x512' && i.type === 'image/png'));
  assert.ok(manifest.icons.some(i => i.purpose === 'maskable'));
});
