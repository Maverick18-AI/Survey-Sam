// Keeps the service worker's precache list in step with the files on disk, so
// a fresh install works with no signal. If this fails after you add, rename or
// delete a file under js/, css/ or img/, update ASSETS in sw.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const sw = readFileSync(new URL('sw.js', root), 'utf8');
const list = sw.match(/const ASSETS = \[([\s\S]*?)\];/);
const assets = [...list[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);

const onDisk = (dir) => readdirSync(new URL(`${dir}/`, root))
  .filter((f) => !f.startsWith('.'))
  .map((f) => `${dir}/${f}`);

test('every file under js/, css/ and img/ is precached', () => {
  const missing = [...onDisk('js'), ...onDisk('css'), ...onDisk('img')].filter((f) => !assets.includes(f));
  assert.deepEqual(missing, [], `Add these to ASSETS in sw.js: ${missing.join(', ')}`);
});

test('the app shell is precached', () => {
  for (const f of ['./', 'index.html', 'manifest.webmanifest', 'favicon.ico']) {
    assert.ok(assets.includes(f), `${f} missing from ASSETS in sw.js`);
  }
});

test('every precached file exists', () => {
  const gone = assets.filter((f) => f !== './' && !existsSync(new URL(f, root)));
  assert.deepEqual(gone, [], `Remove these from ASSETS in sw.js (not on disk): ${gone.join(', ')}`);
});

test('no file is listed twice', () => {
  assert.equal(new Set(assets).size, assets.length);
});

test('index.html loads the offline module and the files it links are precached', () => {
  const html = readFileSync(new URL('index.html', root), 'utf8');
  assert.match(html, /src="js\/offline\.js"/);
  const local = [...html.matchAll(/(?:src|href)="([^"#:]+)"/g)].map((m) => m[1]);
  for (const f of local) assert.ok(assets.includes(f), `index.html links ${f}, which sw.js doesn't precache`);
});

// An update must be offered even when a slow signal opened the saved copy: js/offline.js
// compares what the worker handed the page, not what the server had when the page opened.
test('the page asks the worker which copy it is running, and the worker answers', () => {
  const page = readFileSync(new URL('js/offline.js', root), 'utf8');
  assert.match(page, /postMessage\('served'/);
  assert.match(sw, /event\.data === 'served'/);
  assert.match(sw, /remember\(event, url, res\)/);
});
