// The job's own Points list: points keyed in, measured in the field (traverse,
// control ties) or worked out (COGO), plus any copied in from a file.
// Imported files stay in File Explorer (js/files.js); this is only the job's list.
//
//   job.points = [{ name, n, e, z, desc, src?, from? }]
//
// src says where the point came from. Points saved before src existed have none,
// so pointSource() reads it from the description the tools have always written.

export const SOURCES = {
  key: 'Keyed in',
  trav: 'Traverse',
  tie: 'Control tie',
  cogo: 'COGO',
  file: 'From a file',
};

// Filter groups on the Points screen, in the order the chips show.
export const GROUPS = [
  ['key', 'Keyed in', ['key']],
  ['measured', 'Measured', ['trav', 'tie']],
  ['cogo', 'COGO', ['cogo']],
  ['file', 'From files', ['file']],
];

/** Where a point came from: key, trav, tie, cogo, file, or '' when unknown. */
export function pointSource(p) {
  if (p?.src && SOURCES[p.src]) return p.src;
  const d = String(p?.desc || '').toUpperCase();
  if (d.startsWith('TRAV ')) return 'trav';
  if (d.startsWith('CP ')) return 'tie';
  if (d === 'COGO') return 'cogo';
  return '';
}

/** Short label for the Points table, such as "Keyed in" or "From a file · Lot 14.csv". */
export function sourceLabel(p) {
  const s = pointSource(p);
  if (!s) return '';
  return s === 'file' && p.from ? `${SOURCES.file} · ${p.from}` : SOURCES[s];
}

/** Points in a filter group ('all' or a GROUPS key). */
export function filterPoints(points, group) {
  const g = GROUPS.find((x) => x[0] === group);
  if (!g) return points;
  return points.filter((p) => g[2].includes(pointSource(p)));
}

/** Counts per group, for the chip labels. */
export function groupCounts(points) {
  const out = Object.fromEntries(GROUPS.map(([k]) => [k, 0]));
  for (const p of points) {
    const s = pointSource(p);
    const g = GROUPS.find((x) => x[2].includes(s));
    if (g) out[g[0]]++;
  }
  return out;
}

/**
 * The next free whole point number after the highest one in use, or 1.
 * `taken` is every point the job can see (its own list and its files), so a
 * keyed-in number doesn't hide a file point with the same number by accident.
 */
export function nextPointNumber(taken) {
  let hi = 0;
  for (const p of taken || []) {
    const s = String(p.name ?? '').trim();
    if (/^\d+$/.test(s)) hi = Math.max(hi, Number(s));
  }
  return String(hi + 1);
}
