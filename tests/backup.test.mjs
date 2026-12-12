// Backup bundles and Google Drive sync, against a small stand-in for the Drive API.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBundle, readBundle, mergeJobs, photoIds } from '../js/bundle.js';
import { drive, toPrune, snapshotName, parseSnapshotName, AuthError } from '../js/gdrive.js';

const jpeg = (n) => new Blob([new Uint8Array(Array.from({ length: 300 }, (_, i) => (i * n + 7) % 256))], { type: 'image/jpeg' });
const bytes = async (b) => [...new Uint8Array(await b.arrayBuffer())];

const jobsWithPhotos = () => [
  { id: 'j1', name: 'Lot 14', photos: [{ id: 'p1' }, { id: 'p2' }], notes: [] },
  { id: 'j2', name: 'Main St', photos: [{ id: 'p3' }] },
];

test('a backup file carries photos byte for byte and restores them', async () => {
  const recs = { p1: { blob: jpeg(1), thumb: jpeg(2) }, p2: { blob: jpeg(3), thumb: jpeg(4) } };
  const { text, photos, missing } = await makeBundle(jobsWithPhotos(), async (id) => recs[id]);
  assert.equal(photos, 2);
  assert.equal(missing, 1); // p3 isn't on this device
  const back = readBundle(text);
  assert.equal(back.jobs.length, 2);
  const got = Object.fromEntries(back.photos);
  assert.deepEqual(await bytes(got.p1.blob), await bytes(recs.p1.blob));
  assert.deepEqual(await bytes(got.p2.thumb), await bytes(recs.p2.thumb));
  assert.equal(got.p1.blob.type, 'image/jpeg');
});

test('older jobs-only backups still restore', () => {
  const old = JSON.stringify({ app: 'Survey Buddy', jobs: [{ id: 'a', name: 'Old job', traverses: [] }] });
  const r = readBundle(old);
  assert.equal(r.jobs.length, 1);
  assert.equal(r.photos.length, 0);
  assert.throws(() => readBundle('not json'), /not a Survey Buddy backup/);
  assert.throws(() => readBundle('{"x":1}'), /no jobs/);
});

test('merging replaces same-id jobs, keeps others, and fills missing lists', () => {
  const data = { jobs: [{ id: 'quick', name: 'Quick work', notes: ['local'] }, { id: 'keep', name: 'Keep me' }] };
  const n = mergeJobs(data, [{ id: 'quick', name: 'Quick work', notes: ['backup'] }, { id: 'new', name: 'New' }, { name: 'no id' }]);
  assert.equal(n, 2);
  assert.deepEqual(data.jobs.map((j) => j.id), ['quick', 'keep', 'new']);
  assert.deepEqual(data.jobs[0].notes, ['backup']);
  assert.deepEqual(data.jobs[2].photos, []);
});

test('photoIds lists each photo once', () => {
  assert.deepEqual(photoIds([...jobsWithPhotos(), { id: 'x', name: 'x', photos: [{ id: 'p1' }] }]), ['p1', 'p2', 'p3']);
});

test('snapshot names round-trip and pruning keeps each device\'s newest', () => {
  assert.equal(snapshotName('2026-12-11', 'iPhone a1b2'), 'jobs 2026-12-11 iPhone a1b2.json');
  assert.deepEqual(parseSnapshotName('jobs 2026-12-11 iPhone a1b2.json'), { date: '2026-12-11', device: 'iPhone a1b2' });
  assert.equal(parseSnapshotName('notes.json'), null);
  const files = [];
  for (let d = 1; d <= 9; d++) files.push({ id: `p${d}`, name: `jobs 2026-11-0${d} Phone.json`, modifiedTime: `2026-11-0${d}T10:00:00Z` });
  files.push({ id: 'pc', name: 'jobs 2026-10-01 PC.json', modifiedTime: '2026-10-01T10:00:00Z' });
  const gone = toPrune(files, 3).map((f) => f.id);
  assert.deepEqual(gone.sort(), ['p1', 'p2', 'p3', 'p4', 'p5', 'p6']); // the old PC copy stays
});

// ---------- a stand-in for the Drive REST API ----------
function fakeDrive() {
  const files = new Map();
  let n = 0, clock = Date.parse('2026-12-11T08:00:00Z');
  const calls = [];
  const now = () => new Date(clock += 1000).toISOString();
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });
  const meta = (f) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime, mimeType: f.mimeType });
  function matches(f, q) {
    if (f.trashed) return false;
    for (const [, k, v] of q.matchAll(/(name|mimeType)='((?:[^'\\]|\\.)*)'/g)) if (f[k] !== v.replace(/\\(.)/g, '$1')) return false;
    for (const [, p] of q.matchAll(/'([^']+)' in parents/g)) if (!f.parents.includes(p)) return false;
    return true;
  }
  async function fetchFn(url, opts = {}) {
    const u = new URL(url);
    const method = opts.method || 'GET';
    calls.push(`${method} ${u.pathname}`);
    if (opts.headers?.Authorization !== 'Bearer good') return json({ error: { message: 'bad token' } }, 401);
    const id = decodeURIComponent(u.pathname.split('/files/')[1] || '');
    if (u.pathname === '/drive/v3/files' && method === 'GET') {
      const q = u.searchParams.get('q');
      return json({ files: [...files.values()].filter((f) => matches(f, q)).map(meta) });
    }
    if (u.pathname === '/drive/v3/files' && method === 'POST') {
      const m = JSON.parse(opts.body);
      const f = { id: `f${++n}`, ...m, modifiedTime: now() };
      files.set(f.id, f);
      return json({ id: f.id });
    }
    if (u.pathname === '/upload/drive/v3/files' && method === 'POST') {
      const raw = Buffer.from(await opts.body.arrayBuffer()).toString('latin1');
      const boundary = /boundary=(\S+)/.exec(opts.headers['Content-Type'])[1];
      const parts = raw.split(`--${boundary}`).slice(1, 3).map((p) => p.slice(p.indexOf('\r\n\r\n') + 4));
      const m = JSON.parse(parts[0].trim());
      const body = Buffer.from(parts[1].slice(0, -2), 'latin1');
      const f = { id: `f${++n}`, ...m, content: new Blob([body]), modifiedTime: now() };
      files.set(f.id, f);
      return json(meta(f));
    }
    if (u.pathname.startsWith('/upload/drive/v3/files/') && method === 'PATCH') {
      const f = files.get(id);
      f.content = opts.body; f.modifiedTime = now();
      return json(meta(f));
    }
    if (method === 'DELETE') { files.delete(id); return new Response(null, { status: 204 }); }
    if (u.searchParams.get('alt') === 'media') return new Response(files.get(id).content);
    return json({ error: { message: `unhandled ${method} ${u.pathname}` } }, 400);
  }
  return { files, calls, fetchFn };
}

test('Drive backup uploads jobs and only new photos, then restores onto a new device', async () => {
  const g = fakeDrive();
  const d = drive({ getToken: async () => 'good', fetchFn: g.fetchFn });
  const recs = { p1: { blob: jpeg(1), thumb: jpeg(2) }, p2: { blob: jpeg(3), thumb: jpeg(4) } };
  const jobs = jobsWithPhotos();
  const r1 = await d.backup({ jobsText: JSON.stringify({ jobs }), device: 'iPhone ab12', date: '2026-12-11', photos: photoIds(jobs), getPhoto: async (id) => recs[id] });
  assert.equal(r1.photosSent, 2);
  assert.equal(r1.missing, 1);
  const names = [...g.files.values()].map((f) => f.name).sort();
  assert.deepEqual(names, ['Survey Buddy backup', 'jobs 2026-12-11 iPhone ab12.json', 'p1.jpg', 'p1.thumb.jpg', 'p2.jpg', 'p2.thumb.jpg', 'photos']);

  // Same day again: the snapshot is replaced in place and no photo is sent twice
  jobs[0].name = 'Lot 14 revised';
  const r2 = await d.backup({ jobsText: JSON.stringify({ jobs }), device: 'iPhone ab12', date: '2026-12-11', photos: photoIds(jobs), getPhoto: async (id) => recs[id] });
  assert.equal(r2.photosSent, 0);
  assert.equal(r2.photosInDrive, 2);
  assert.equal([...g.files.values()].filter((f) => f.name.startsWith('jobs ')).length, 1);

  // A second device backs up alongside, never over, the first
  await d.backup({ jobsText: JSON.stringify({ jobs: [] }), device: 'Windows PC 9z9z', date: '2026-12-11', photos: [], getPhoto: async () => null });
  const snaps = await d.snapshots();
  assert.deepEqual(snaps.map((s) => s.device), ['Windows PC 9z9z', 'iPhone ab12']);

  // Restore the phone's copy on a device that has p2 but not p1
  const phone = snaps.find((s) => s.device === 'iPhone ab12');
  const back = await d.restore({ fileId: phone.id, hasPhoto: async (id) => id === 'p2' });
  assert.equal(back.jobs[0].name, 'Lot 14 revised');
  assert.deepEqual(back.photos.map(([id]) => id), ['p1']);
  assert.deepEqual(await bytes(back.photos[0][1].blob), await bytes(recs.p1.blob));
  assert.deepEqual(await bytes(back.photos[0][1].thumb), await bytes(recs.p1.thumb));
  assert.equal(back.photosMissing, 1); // p3 was never on any device
});

test('an expired token is reported as a sign-in problem', async () => {
  const g = fakeDrive();
  const d = drive({ getToken: async () => 'stale', fetchFn: g.fetchFn });
  await assert.rejects(d.snapshots(), AuthError);
});

test('old snapshots are pruned after a backup', async () => {
  const g = fakeDrive();
  const d = drive({ getToken: async () => 'good', fetchFn: g.fetchFn });
  for (let i = 1; i <= 63; i++) {
    const date = new Date(Date.UTC(2026, 8, i)).toISOString().slice(0, 10);
    await d.backup({ jobsText: '{"jobs":[]}', device: 'iPhone ab12', date, photos: [], getPhoto: async () => null });
  }
  assert.equal((await d.snapshots()).length, 60);
});
