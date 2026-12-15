// Imported files kept as their own files on a job (job.files), like a small
// file explorer, instead of being merged into the job's Points list.
//
//   job.files = [{ id, name, added, source, format, points: [{ name, n, e, z, desc }] }]
//
// Points are stored already converted to the job's units. Tools that look up a
// point number (COGO, control ties, sewer, etc.) search the job's own Points
// list first, then the files, newest file first, so nothing needs merging.

export const SOURCES = { device: 'This device', drive: 'Google Drive', share: 'Shared', paste: 'Pasted' };

const key = (name) => String(name ?? '').trim().toUpperCase();

/** A name not already used by another file in the job: "Lot 14.csv", then "Lot 14 (2).csv". */
export function uniqueName(files, name) {
  const base = String(name || '').trim() || 'Pasted points.csv';
  const taken = new Set((files || []).map((f) => f.name.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  const m = /^(.*?)(\.[a-z0-9]{1,5})?$/i.exec(base);
  for (let i = 2; ; i++) {
    const n = `${m[1]} (${i})${m[2] || ''}`;
    if (!taken.has(n.toLowerCase())) return n;
  }
}

/** A file record ready to push onto job.files. */
export function makeFile({ id, name, source = 'device', format = 'csv', points = [], files = [], now = new Date() }) {
  return {
    id,
    name: uniqueName(files, name),
    added: now.toISOString(),
    source,
    format,
    points: points.map((p) => ({ name: String(p.name), n: p.n, e: p.e, z: p.z ?? '', desc: String(p.desc || '') })),
  };
}

/** Newest first. */
export const sortedFiles = (job) => [...(job.files || [])].sort((a, b) => String(b.added).localeCompare(String(a.added)));

/**
 * Every point a tool can pick from: the Points list, then each file (newest
 * first). A point number appears once, taken from the first place it's found.
 * File points carry `file` (the file's name).
 */
export function allPoints(job) {
  const seen = new Set();
  const out = [];
  const add = (p, file) => {
    const k = key(p.name);
    if (!k || seen.has(k)) return;
    seen.add(k);
    out.push(file ? { ...p, file } : p);
  };
  (job.points || []).forEach((p) => add(p));
  sortedFiles(job).forEach((f) => f.points.forEach((p) => add(p, f.name)));
  return out;
}

/** The point a tool should use for a typed point number, or undefined. */
export function findPoint(job, name) {
  const k = key(name);
  if (!k) return undefined;
  const own = (job.points || []).find((p) => key(p.name) === k);
  if (own) return own;
  for (const f of sortedFiles(job)) {
    const p = f.points.find((q) => key(q.name) === k);
    if (p) return { ...p, file: f.name };
  }
  return undefined;
}

/** Filter files by a search box: matches file names, point numbers and descriptions. */
export function searchFiles(files, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return files;
  return files.filter((f) => f.name.toLowerCase().includes(q)
    || f.points.some((p) => String(p.name).toLowerCase() === q || String(p.desc || '').toLowerCase().includes(q)));
}
