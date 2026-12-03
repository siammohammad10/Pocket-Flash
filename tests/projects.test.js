import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ProjectStore, slug, sourcePath, textHash } from '../web/js/projects.js';

class MemoryStorage {
  constructor() { this.map = new Map(); }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) { this.map.set(k, String(v)); }
  removeItem(k) { this.map.delete(k); }
}

test('saves, lists newest first, renames and removes projects', async () => {
  const store = new ProjectStore(new MemoryStorage());
  const a = store.create({ name: 'Blink', board: 'uno', kind: 'arduino', code: 'a' });
  await new Promise(r => setTimeout(r, 5));
  const b = store.create({ name: 'Blink', board: 'nano', kind: 'arduino', code: 'b' });
  assert.equal(b.name, 'Blink 2', 'names stay unique');
  assert.deepEqual(store.list().map(p => p.id), [b.id, a.id]);
  await new Promise(r => setTimeout(r, 5));
  store.update(a.id, { code: 'a2' });
  assert.equal(store.list()[0].id, a.id);
  assert.equal(store.get(a.id).code, 'a2');
  assert.equal(store.rename(a.id, 'blink 2').name, 'blink 2 2');
  assert.equal(store.rename(a.id, '  ').name, 'blink 2 2', 'a blank name keeps the old one');
  store.currentId = a.id;
  store.remove(a.id);
  assert.equal(store.get(a.id), null);
  assert.equal(store.currentId, null, 'removing the open project closes it');
  assert.equal(store.update('nope', { code: 'x' }), null);
});

test('survives broken or blocked storage', () => {
  const broken = new MemoryStorage();
  broken.setItem('pocketflash.projects', '{not json');
  assert.deepEqual(new ProjectStore(broken).list(), []);
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() {} };
  const store = new ProjectStore(blocked);
  assert.deepEqual(store.list(), []);
  assert.throws(() => store.create({ name: 'x', board: 'uno', kind: 'arduino', code: '' }), /storage is full/);
  assert.equal(store.currentId, null);
});

test('makes folder names and source paths the Arduino IDE and Pico SDK expect', () => {
  assert.equal(slug('My Blink test!'), 'my-blink-test');
  assert.equal(slug('Température sensor'), 'temperature-sensor');
  assert.equal(slug('!!!'), 'project');
  assert.equal(sourcePath('blink', 'arduino'), 'blink/blink.ino');
  assert.equal(sourcePath('sketches/fade-led', 'esp32'), 'sketches/fade-led/fade-led.ino');
  assert.equal(sourcePath('/pico/adc/', 'c'), 'pico/adc/main.c');
  assert.equal(sourcePath('fpga/blink', 'verilog'), 'fpga/blink/top.v');
  assert.equal(sourcePath('a b/../c', 'arduino'), 'a-b/c/c.ino');
  assert.throws(() => sourcePath(' / ', 'c'), /folder name/);
});

test('text hashes change with the text', () => {
  assert.equal(textHash('abc'), textHash('abc'));
  assert.notEqual(textHash('abc'), textHash('abd'));
});
