// Google Drive backup. Talks to the Drive REST API straight from the browser
// with a short-lived token from Google sign-in, so there's no server.
//
// It uses the drive.file scope: the app can see only the files it made, not
// the rest of the person's Drive. Everything goes in one visible folder:
//
//   Survey Buddy backup/
//     jobs 2026-12-11 iPhone a1b2.json   one per device per day (last 60 kept)
//     photos/<photo id>.jpg              full size, uploaded once
//     photos/<photo id>.thumb.jpg        thumbnail
//
// One snapshot per device per day means a new, empty phone can never write
// over the last good backup from the old one.

import { photoIds } from './bundle.js';

export const SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const FOLDER = 'Survey Buddy backup';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
export const KEEP = 60;
/** Folder the app makes for files to import (email attachments saved to Drive). */
export const INBOX = 'Survey Sam inbox';
const SHEET_MIME = 'application/vnd.google-apps.spreadsheet';

export class AuthError extends Error {}

const q = (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");

/** Snapshot names sort by date. The device tag tells phones apart. */
export const snapshotName = (date, device) => `jobs ${date} ${device}.json`;
export function parseSnapshotName(name) {
  const m = /^jobs (\d{4}-\d{2}-\d{2}) (.+)\.json$/.exec(name || '');
  return m ? { date: m[1], device: m[2] } : null;
}

/** Which snapshots to delete: all but the newest `keep`, never the newest from any device. */
export function toPrune(files, keep = KEEP) {
  const snaps = files.filter((f) => parseSnapshotName(f.name))
    .sort((a, b) => (b.modifiedTime || '').localeCompare(a.modifiedTime || ''));
  const newestPerDevice = new Set();
  const seen = new Set();
  for (const f of snaps) {
    const d = parseSnapshotName(f.name).device;
    if (!seen.has(d)) { seen.add(d); newestPerDevice.add(f.id); }
  }
  return snaps.slice(keep).filter((f) => !newestPerDevice.has(f.id));
}

/**
 * A Drive client. `getToken()` returns an access token (or throws).
 * `fetchFn` is injectable so tests can stand in for Google.
 */
export function drive({ getToken, fetchFn = (...a) => fetch(...a) }) {
  async function call(url, opts = {}) {
    const token = await getToken();
    const res = await fetchFn(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: `Bearer ${token}` } });
    if (res.status === 401) throw new AuthError('Google sign-in expired. Tap Connect again.');
    if (!res.ok) {
      let msg = `Google Drive said ${res.status}`;
      try { const j = await res.json(); if (j?.error?.message) msg += `: ${j.error.message}`; } catch { /* keep the status */ }
      throw new Error(msg);
    }
    return res;
  }

  async function list(query, fields = 'id,name,modifiedTime,size') {
    const out = [];
    let pageToken = '';
    do {
      const p = new URLSearchParams({ q: query, fields: `nextPageToken,files(${fields})`, pageSize: '1000', spaces: 'drive' });
      if (pageToken) p.set('pageToken', pageToken);
      const j = await (await call(`${API}/files?${p}`)).json();
      out.push(...(j.files || []));
      pageToken = j.nextPageToken || '';
    } while (pageToken);
    return out;
  }

  async function folder(name, parent = 'root') {
    const found = await list(`name='${q(name)}' and mimeType='${FOLDER_MIME}' and '${q(parent)}' in parents and trashed=false`, 'id,name');
    if (found.length) return found[0].id;
    const res = await call(`${API}/files?fields=id`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: [parent] }),
    });
    return (await res.json()).id;
  }

  async function create(name, parent, body, mime) {
    const boundary = `sb${Math.random().toString(36).slice(2)}`;
    const meta = JSON.stringify({ name, parents: [parent], mimeType: mime });
    const multipart = new Blob([
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n`,
      `--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`, body, `\r\n--${boundary}--`,
    ]);
    const res = await call(`${UPLOAD}/files?uploadType=multipart&fields=id,name,modifiedTime`, {
      method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body: multipart,
    });
    return res.json();
  }

  async function replace(id, body, mime) {
    const res = await call(`${UPLOAD}/files/${encodeURIComponent(id)}?uploadType=media&fields=id,name,modifiedTime`, {
      method: 'PATCH', headers: { 'Content-Type': mime }, body,
    });
    return res.json();
  }

  const remove = (id) => call(`${API}/files/${encodeURIComponent(id)}`, { method: 'DELETE' });
  const download = (id) => call(`${API}/files/${encodeURIComponent(id)}?alt=media`);

  async function folders() {
    const root = await folder(FOLDER);
    const photos = await folder('photos', root);
    return { root, photos };
  }

  /**
   * Back up. `jobsText` is the jobs JSON. `photos` are the ids of the photos the jobs use;
   * `getPhoto(id)` returns { blob, thumb } from this device. Photos already in
   * Drive are skipped, since a photo never changes once taken.
   */
  async function backup({ jobsText, device, date, photos: ids = [], getPhoto, onProgress }) {
    const f = await folders();
    const name = snapshotName(date, device);
    const snaps = await list(`'${q(f.root)}' in parents and trashed=false and mimeType='application/json'`);
    const today = snaps.find((s) => s.name === name);
    const body = new Blob([jobsText], { type: 'application/json' });
    const saved = today ? await replace(today.id, body, 'application/json') : await create(name, f.root, body, 'application/json');

    const have = new Set((await list(`'${q(f.photos)}' in parents and trashed=false`, 'id,name')).map((x) => x.name));
    const todo = ids.filter((id) => !have.has(`${id}.jpg`));
    let sent = 0, missing = 0;
    for (const id of todo) {
      onProgress?.(sent + missing + 1, todo.length);
      let rec = null;
      try { rec = await getPhoto(id); } catch { /* not on this device */ }
      if (!rec?.blob) { missing++; continue; }
      if (rec.thumb && !have.has(`${id}.thumb.jpg`)) await create(`${id}.thumb.jpg`, f.photos, rec.thumb, 'image/jpeg');
      await create(`${id}.jpg`, f.photos, rec.blob, 'image/jpeg');
      sent++;
    }

    let pruned = 0;
    const all = today ? snaps : [...snaps, saved];
    for (const old of toPrune(all)) { try { await remove(old.id); pruned++; } catch { /* try again next time */ } }
    return { name, photosSent: sent, photosInDrive: [...have].filter((n) => n.endsWith('.jpg') && !n.endsWith('.thumb.jpg')).length + sent, missing, pruned };
  }

  /** Snapshots in Drive, newest first. */
  async function snapshots() {
    const f = await folders();
    const files = await list(`'${q(f.root)}' in parents and trashed=false and mimeType='application/json'`);
    return files.filter((x) => parseSnapshotName(x.name))
      .map((x) => ({ ...x, ...parseSnapshotName(x.name) }))
      .sort((a, b) => (b.modifiedTime || '').localeCompare(a.modifiedTime || ''));
  }

  /**
   * Restore one snapshot. Returns { jobs, photos } where photos is a list of
   * [id, { blob, thumb }] for the pictures this device doesn't have yet.
   */
  async function restore({ fileId, hasPhoto, onProgress }) {
    const text = await (await download(fileId)).text();
    let parsed;
    try { parsed = JSON.parse(text); } catch { throw new Error('That backup in Drive is damaged.'); }
    const jobs = Array.isArray(parsed) ? parsed : parsed.jobs;
    if (!Array.isArray(jobs)) throw new Error('That backup in Drive has no jobs in it.');
    const ids = photoIds(jobs);
    const f = await folders();
    const byName = new Map((await list(`'${q(f.photos)}' in parents and trashed=false`, 'id,name')).map((x) => [x.name, x.id]));
    const photos = [];
    const want = [];
    for (const id of ids) if (!(await hasPhoto(id)) && byName.has(`${id}.jpg`)) want.push(id);
    for (let i = 0; i < want.length; i++) {
      const id = want[i];
      onProgress?.(i + 1, want.length);
      const blob = await (await download(byName.get(`${id}.jpg`))).blob();
      const thumbId = byName.get(`${id}.thumb.jpg`);
      const thumb = thumbId ? await (await download(thumbId)).blob() : blob;
      photos.push([id, { blob: new Blob([blob], { type: 'image/jpeg' }), thumb: new Blob([thumb], { type: 'image/jpeg' }) }]);
    }
    return { jobs, photos, photosMissing: ids.filter((id) => !byName.has(`${id}.jpg`)).length };
  }

  /**
   * Text of a file picked for import. A Google Sheet is exported as CSV;
   * other Google formats (Docs, Slides) have no file to read.
   */
  async function readText(id, mimeType = '') {
    if (mimeType === SHEET_MIME) {
      return (await call(`${API}/files/${encodeURIComponent(id)}/export?mimeType=text%2Fcsv`)).text();
    }
    if (mimeType.startsWith('application/vnd.google-apps.')) throw new Error('That is a Google Doc, not a file. Pick a CSV, TXT or collector file.');
    return (await download(id)).text();
  }

  /** The inbox folder's id, made the first time it's needed. */
  const inbox = () => folder(INBOX);

  return { backup, snapshots, restore, list, folder, readText, inbox };
}
