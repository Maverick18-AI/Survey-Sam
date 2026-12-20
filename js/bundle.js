// Backup files that carry photos as well as jobs.
// Jobs live in localStorage and photos live in IndexedDB, so a backup that
// only saves jobs loses every picture. A bundle is the usual job backup JSON
// plus a `photoData` map of base64 JPEGs, so one file restores everything.
// Older backups without photoData still restore (jobs only).

const toB64 = async (blob) => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

// A backup file can come from anyone, so a photo is only ever stored as an
// image. A file that claims to be text/html (or anything else) becomes a JPEG
// blob, so opening the photo can never run a page from this site's origin.
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif', 'image/avif'];
export const safeImageType = (t) => (IMAGE_TYPES.includes(String(t || '').toLowerCase()) ? String(t).toLowerCase() : 'image/jpeg');

export const fromB64 = (b64, type = 'image/jpeg') => {
  const s = atob(b64);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return new Blob([bytes], { type: safeImageType(type) });
};

/** Every photo id that a list of jobs points to. */
export const photoIds = (jobs) => [...new Set(jobs.flatMap((j) => (j.photos || []).map((p) => p.id)).filter(Boolean))];

/**
 * Build a backup file. `readPhoto(id)` returns { blob, thumb } or nothing.
 * Returns { text, photos, missing } so the screen can say how many pictures went in.
 */
export async function makeBundle(jobs, readPhoto, onProgress) {
  const photoData = {};
  const ids = photoIds(jobs);
  let missing = 0;
  for (let i = 0; i < ids.length; i++) {
    onProgress?.(i + 1, ids.length);
    let rec = null;
    try { rec = await readPhoto(ids[i]); } catch { /* treated as missing */ }
    if (!rec?.blob) { missing++; continue; }
    photoData[ids[i]] = { type: rec.blob.type || 'image/jpeg', full: await toB64(rec.blob), thumb: rec.thumb ? await toB64(rec.thumb) : '' };
  }
  const text = JSON.stringify({ app: 'Survey Sam', exported: new Date().toISOString(), version: 1, jobs, photoData });
  return { text, photos: Object.keys(photoData).length, missing };
}

/** Read a backup file (bundle or older jobs-only file). Returns { jobs, photos: [[id, { blob, thumb }]] }. */
export function readBundle(text) {
  let parsed;
  try { parsed = JSON.parse(text); } catch { throw new Error('That file is not a Survey Sam backup.'); }
  const jobs = Array.isArray(parsed) ? parsed : parsed?.jobs;
  if (!Array.isArray(jobs)) throw new Error('That file has no jobs in it.');
  const photos = [];
  for (const [id, p] of Object.entries(parsed.photoData || {})) {
    if (!p?.full) continue;
    photos.push([id, { blob: fromB64(p.full, p.type), thumb: p.thumb ? fromB64(p.thumb, p.type) : fromB64(p.full, p.type) }]);
  }
  return { jobs, photos };
}

/** Merge jobs into the app's data. Jobs with the same id are replaced. Returns how many came in. */
export function mergeJobs(data, jobs) {
  let n = 0;
  for (const j of jobs) {
    if (!j || !j.id || !j.name) continue;
    // Backups from older versions may lack lists added since
    for (const k of ['points', 'traverses', 'levels', 'sewers', 'notes', 'ties', 'photos']) if (!Array.isArray(j[k])) j[k] = [];
    const i = data.jobs.findIndex((x) => x.id === j.id);
    if (i >= 0) data.jobs[i] = j; else data.jobs.push(j);
    n++;
  }
  return n;
}
