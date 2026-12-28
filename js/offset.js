// Line offsets: points square to a line, left or right, at any distance along it.
// Pure math with no page code, so it runs in Node for tests and the audit.
//
// Elevation rule: an offset does NOT take the slope of the line. By default each
// offset has its own elevation (one value is level; a start and an end value give
// the offset its own grade). Following the line is a choice made per offset, and
// even then the slope is never carried past either end: the end elevation holds.

export class LineOffsetError extends Error {}

const MAX_POINTS = 500;
const has = (v) => v != null && String(v).trim() !== '';

/** A typed number, allowing 1,234.56. NaN for anything else, blank included. */
function num(v) {
  const s = String(v ?? '').trim().replace(/^([+-]?\d{1,3})((?:,\d{3})+)(?=\.|$)/, (m) => m.replace(/,/g, ''));
  return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
}

const trim = (v) => String(+v.toFixed(3));

function endPoint(p, label) {
  if (!has(p?.n) || !has(p?.e)) throw new LineOffsetError('Enter the northing and easting of both ends of the line.');
  const n = num(p.n), e = num(p.e), z = has(p.z) ? num(p.z) : null;
  if (!Number.isFinite(n) || !Number.isFinite(e)) throw new LineOffsetError(`The ${label} northing or easting is not a number.`);
  if (Number.isNaN(z)) throw new LineOffsetError(`The ${label} elevation is not a number.`);
  return { n, e, z };
}

/** Distances along the line, sorted, with the start and end always in and repeats dropped. */
function distancesAlong(length, { interval, extend, others }) {
  const list = [0, length];
  if (has(interval)) {
    const step = num(interval);
    if (!(step > 0)) throw new LineOffsetError('The interval has to be a number above 0.');
    if (length / step > MAX_POINTS) throw new LineOffsetError(`That interval makes more than ${MAX_POINTS} points. Use a larger one.`);
    for (let i = 1; i * step < length; i++) list.push(i * step);
  }
  if (has(extend)) {
    const x = num(extend);
    if (!(x >= 0)) throw new LineOffsetError('The distance past each end has to be a number, 0 or more.');
    list.push(-x, length + x);
  }
  for (const t of String(others ?? '').split(/[\s,;]+/).filter(Boolean)) {
    const x = num(t);
    if (!Number.isFinite(x)) throw new LineOffsetError(`"${t}" in the other distances is not a number.`);
    list.push(x);
  }
  // The start and end come first, so a repeat within 0.0005 keeps the exact end
  const out = [];
  for (const x of list) if (!out.some((y) => Math.abs(x - y) < 0.0005)) out.push(x);
  return out.sort((a, b) => a - b);
}

/** Straight between z1 at the start and z2 at the end; past either end that end's value holds. */
function heldElevation(z1, z2, along, length) {
  if (along <= 0) return z1;
  if (along >= length) return z2;
  return z1 + ((z2 - z1) * along) / length;
}

/** The elevation rule of one offset as a function of distance along, or an error message. */
function elevationRule(o, a, b, length) {
  if (o.elev === 'line') {
    if (a.z == null || b.z == null) return { error: 'following the line needs an elevation at both ends of the line.' };
    const dz = has(o.dz) ? num(o.dz) : 0;
    if (!Number.isFinite(dz)) return { error: 'the height above or below the line is not a number.' };
    return { at: (x) => heldElevation(a.z, b.z, x, length) + dz };
  }
  if (!has(o.z1)) return has(o.z2) ? { error: 'enter the elevation at the start too.' } : { at: () => null };
  const z1 = num(o.z1), z2 = has(o.z2) ? num(o.z2) : z1;
  if (!Number.isFinite(z1) || !Number.isFinite(z2)) return { error: 'the elevation is not a number.' };
  return { at: (x) => heldElevation(z1, z2, x, length) };
}

/**
 * Offsets from the line a -> b. Left and right are as seen facing from a to b.
 *   a, b      { n, e, z } as typed (z optional)
 *   offsets   [{ dist, side: 'L'|'R', elev: 'own'|'line', z1, z2, dz }]
 *   interval, extend, others   where along the line, besides the two ends
 * Returns { a, b, length, az, grade, points, errors }. An offset with a bad entry
 * is left out and named in errors; one with no distance yet is skipped.
 */
export function computeLineOffsets({ a: rawA, b: rawB, offsets = [], interval, extend, others }) {
  const a = endPoint(rawA, 'start'), b = endPoint(rawB, 'end');
  const dN = b.n - a.n, dE = b.e - a.e, length = Math.hypot(dN, dE);
  if (length < 0.0005) throw new LineOffsetError('The start and end are the same point, so the line has no direction.');
  const un = dN / length, ue = dE / length;
  const alongs = distancesAlong(length, { interval, extend, others });
  const points = [], errors = [];
  offsets.forEach((o, index) => {
    if (!has(o.dist)) return;
    const dist = num(o.dist);
    if (!(dist >= 0)) { errors.push(`Offset ${index + 1}: the distance has to be a number, 0 or more. Pick left or right with the buttons.`); return; }
    if (o.side === '') { errors.push(`Offset ${index + 1}: pick left or right.`); return; }
    const rule = elevationRule(o, a, b, length);
    if (rule.error) { errors.push(`Offset ${index + 1}: ${rule.error}`); return; }
    const side = o.side === 'L' ? 'L' : 'R', s = side === 'R' ? dist : -dist;
    for (const along of alongs) {
      const at = along === 0 ? 'start' : along === length ? 'end' : '';
      points.push({
        index, dist, side, along, at,
        n: a.n + along * un - s * ue, e: a.e + along * ue + s * un, z: rule.at(along),
        // The line's own elevation there, for comparing. Off the ends the line has none.
        lineZ: a.z != null && b.z != null && along >= 0 && along <= length ? heldElevation(a.z, b.z, along, length) : null,
      });
    }
  });
  const az = ((Math.atan2(dE, dN) * 180) / Math.PI + 360) % 360;
  return { a, b, length, az, grade: a.z != null && b.z != null ? ((b.z - a.z) / length) * 100 : null, points, errors };
}

/** "10 R" */
export const offsetTag = (p) => (p.dist === 0 ? 'On line' : `${trim(p.dist)} ${p.side}`);

/** "Start", "End", or the distance from the start. */
export const alongTag = (p) => (p.at === 'start' ? 'Start' : p.at === 'end' ? 'End' : trim(p.along));

/**
 * The offsets as points for the job's list: numbered up from `start`, skipping
 * every number in `taken` so nothing already in the job is written over.
 */
export function numberOffsets(points, start, taken = [], code = '') {
  const used = new Set([...taken].map((x) => String(x).trim()));
  const [, head, digits] = /^(.*?)(\d*)$/.exec(String(start).trim());
  let k = digits === '' ? 1 : Number(digits);
  return points.map((p) => {
    let name;
    do name = head + String(k++).padStart(digits.length, '0'); while (used.has(name));
    return { name, n: p.n, e: p.e, z: p.z ?? '', src: 'cogo',
      desc: `${String(code).trim() || 'OS'} ${offsetTag(p).toUpperCase()} @ ${alongTag(p).toUpperCase()}` };
  });
}
