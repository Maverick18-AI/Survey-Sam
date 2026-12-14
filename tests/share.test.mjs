// Getting files in without a server: Android share target and Import from Drive.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sharedResponse, takeSharedFile, projectNumber, isImportable, IMPORT_EXTS, SHARE_CACHE, SHARE_KEY } from '../js/inbox.js';
import { drive } from '../js/gdrive.js';

const root = new URL('../', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('manifest.webmanifest', root), 'utf8'));
const sw = readFileSync(new URL('sw.js', root), 'utf8');

// A stand-in for CacheStorage with one cache
function fakeCaches() {
  const stores = new Map();
  return {
    stores,
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const m = stores.get(name);
      return { put: async (k, r) => m.set(k, r), match: async (k) => m.get(k), delete: async (k) => m.delete(k) };
    },
  };
}

test('the manifest offers Survey Sam as an Android share target for collector files', () => {
  const t = manifest.share_target;
  assert.equal(t.method, 'POST');
  assert.equal(t.enctype, 'multipart/form-data');
  assert.match(t.action, /share-target/);
  const accept = t.params.files[0].accept;
  for (const ext of IMPORT_EXTS) assert.ok(accept.includes(`.${ext}`), `.${ext} missing from share_target accept`);
  assert.equal(t.params.files[0].name, 'file');
});

test('sw.js handles the share POST and uses the same cache, key and file types as js/inbox.js', () => {
  assert.match(sw, /searchParams\.has\('share-target'\)/);
  assert.ok(sw.includes(`const SHARE_CACHE = '${SHARE_CACHE}'`));
  assert.ok(sw.includes(`const SHARE_KEY = '${SHARE_KEY}'`));
  assert.ok(sw.includes(`const IMPORT_EXTS = [${IMPORT_EXTS.map((e) => `'${e}'`).join(', ')}]`));
  assert.match(sw, /getAll\('file'\)/);
  assert.match(sw, /#import/);
  // the share cache must survive the cleanup in activate
  assert.match(sw, /new Set\(\[CACHE, FONTS, 'survey-buddy-share'\]\)/);
});

test('a shared file is parked and read back once, with its name', async () => {
  const caches = fakeCaches();
  const csv = new File(['101,5000,5000,100,IP\n'], 'Lot 14 points.csv', { type: 'text/csv' });
  const photo = new File(['xx'], 'site.jpg', { type: 'image/jpeg' });
  const res = sharedResponse([photo, csv]);
  await (await caches.open(SHARE_CACHE)).put(SHARE_KEY, res);
  const got = await takeSharedFile(caches);
  assert.equal(got.name, 'Lot 14 points.csv');
  assert.equal(got.text, '101,5000,5000,100,IP\n');
  assert.equal(got.count, 2);
  assert.equal(await takeSharedFile(caches), null); // gone after reading
});

test('shared text with no file reads like pasted text; empty shares store nothing', async () => {
  const caches = fakeCaches();
  await (await caches.open(SHARE_CACHE)).put(SHARE_KEY, sharedResponse([], '1,2,3,4,CP'));
  const got = await takeSharedFile(caches);
  assert.equal(got.name, '');
  assert.equal(got.text, '1,2,3,4,CP');
  assert.equal(sharedResponse([], '  '), null);
  assert.equal(sharedResponse([new File([], 'empty.csv')]), null);
  assert.equal(await takeSharedFile(undefined), null);
});

test('file types and the picker app ID', () => {
  assert.ok(isImportable('JOB1.RW5'));
  assert.ok(isImportable('a.b.jxl'));
  assert.ok(!isImportable('photo.jpg'));
  assert.equal(projectNumber('731687894241-abc.apps.googleusercontent.com'), '731687894241');
  assert.equal(projectNumber(''), '');
});

test('Drive readText downloads files, exports Sheets as CSV and refuses Docs', async () => {
  const calls = [];
  const fetchFn = async (url) => {
    calls.push(url);
    if (url.includes('/export?mimeType=text%2Fcsv')) return new Response('1,2,3');
    if (url.includes('alt=media')) return new Response('PNEZD file');
    if (url.includes('/files?')) return new Response(JSON.stringify({ files: [{ id: 'inbox1', name: 'Survey Sam inbox' }] }));
    return new Response('{}', { status: 404 });
  };
  const gd = drive({ getToken: async () => 't', fetchFn });
  assert.equal(await gd.readText('f1', 'text/csv'), 'PNEZD file');
  assert.equal(await gd.readText('s1', 'application/vnd.google-apps.spreadsheet'), '1,2,3');
  await assert.rejects(gd.readText('d1', 'application/vnd.google-apps.document'), /Google Doc/);
  assert.equal(await gd.inbox(), 'inbox1');
  assert.equal(new URL(calls.at(-1)).searchParams.get('q').split(' and ')[0], "name='Survey Sam inbox'");
});
