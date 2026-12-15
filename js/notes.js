// Field notes and control tie helpers (pure functions, no page code).
import { parseDirection, formatDirection, norm360 } from './angles.js';
import { forward, inverse } from './cogo.js';
import { fixed } from './num.js';
import { geoText } from './geo.js';

const has = (v) => v != null && String(v).trim() !== '';

/** Quick-entry labels offered as one-tap buttons in field notes. */
export const NOTE_CHIPS = ['Weather', 'Crew', 'Instrument', 'Found', 'Set', 'Benchmark', 'Backsight', 'Issue'];

/** Field notes as plain text, grouped by day, oldest first. */
export function notesToText(entries, title = 'FIELD NOTES', units = 'm') {
  const sorted = [...entries].sort((a, b) => String(a.time).localeCompare(String(b.time)));
  const L = [title];
  let day = '';
  for (const e of sorted) {
    const d = new Date(e.time);
    const thisDay = d.toDateString();
    if (thisDay !== day) { L.push('', d.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }).toUpperCase()); day = thisDay; }
    const t = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    const body = String(e.text || '').trim().split('\n');
    L.push(`${t}  ${e.tag ? `[${e.tag}] ` : ''}${body[0]}`);
    body.slice(1).forEach((line) => L.push(`       ${line}`));
    if (e.geo) L.push(`       Location: ${geoText(e.geo, units)}`);
  }
  return L.join('\n');
}

/** Cardinal and clock-style directions used when no bearing was measured. */
const CARDINAL = { N: 0, NNE: 22.5, NE: 45, ENE: 67.5, E: 90, ESE: 112.5, SE: 135, SSE: 157.5, S: 180, SSW: 202.5, SW: 225, WSW: 247.5, W: 270, WNW: 292.5, NW: 315, NNW: 337.5 };

/**
 * Read a tie direction: a bearing or azimuth, or a cardinal word such as NE.
 * Returns { az, approx } where approx is true for cardinal words.
 */
export function parseTieDirection(text) {
  if (!has(text)) return { az: NaN, approx: false };
  const s = String(text).trim().toUpperCase();
  if (CARDINAL[s] != null) return { az: CARDINAL[s], approx: true };
  const az = parseDirection(s);
  return { az, approx: false };
}

const numOrNaN = (v) => (has(v) ? Number(v) : NaN);

/**
 * Distance and azimuth from the control point to a tie object by inverse,
 * when both have a northing and easting. Returns null otherwise.
 */
export function tieInverse(cp, t) {
  const a = { n: numOrNaN(cp?.n), e: numOrNaN(cp?.e) };
  const b = { n: numOrNaN(t?.n), e: numOrNaN(t?.e) };
  if (![a.n, a.e, b.n, b.e].every(Number.isFinite)) return null;
  const r = inverse(a, b);
  return r.dist > 0 ? { dist: r.dist, az: r.az } : null;
}

/**
 * One tie with its distance and direction settled.
 * A typed (measured) distance wins; with none, the inverse from coordinates fills in.
 * A typed bearing or azimuth wins; a rough word such as NE, or nothing, gives way to the inverse.
 * check is measured minus computed, when both exist.
 */
export function resolveTie(cp, t) {
  const calc = tieInverse(cp, t);
  const meas = Number(t.dist) > 0 ? Number(t.dist) : NaN;
  const typed = parseTieDirection(t.dir);
  const dist = Number.isFinite(meas) ? meas : calc ? calc.dist : NaN;
  const distSrc = Number.isFinite(meas) ? 'measured' : calc ? 'computed' : '';
  let az = NaN, approx = false, dirSrc = '';
  if (Number.isFinite(typed.az) && !(typed.approx && calc)) { az = typed.az; approx = typed.approx; dirSrc = 'typed'; }
  else if (calc) { az = calc.az; dirSrc = 'computed'; }
  const check = Number.isFinite(meas) && calc ? meas - calc.dist : NaN;
  return { calc, dist, distSrc, az, approx, dirSrc, check };
}

/**
 * Ties as plan offsets from the control point, for drawing a sketch.
 * Pass the control point to fill distances and directions from coordinates.
 * Ties without a usable direction are spread evenly around the point so they still show.
 */
export function tieGeometry(ties, cp = {}) {
  const usable = ties.map((t) => ({ t, r: resolveTie(cp, t) })).filter((x) => x.r.dist > 0);
  const out = [];
  let spread = 0;
  const unknown = usable.filter((x) => !Number.isFinite(x.r.az)).length;
  for (const { t, r } of usable) {
    let { az, approx } = r;
    let guessed = false;
    if (!Number.isFinite(az)) { az = norm360(45 + (360 / Math.max(unknown, 1)) * spread++); guessed = true; }
    const p = forward({ n: 0, e: 0 }, az, r.dist);
    out.push({ ...t, az, approx, guessed, n: p.n, e: p.e, distValue: r.dist, distSrc: r.distSrc, dirSrc: r.dirSrc, check: r.check });
  }
  return out;
}

/** Direction text for a resolved tie: the rough word as typed, or a formatted bearing/azimuth. */
export function tieDirText(t, r, dirMode = 'bearing') {
  if (!Number.isFinite(r.az)) return '';
  return r.approx ? String(t.dir).trim().toUpperCase() : formatDirection(r.az, dirMode);
}

/** Short check text: "calc 18.43, diff -0.01" when measured and computed both exist. */
export function tieCheckText(r) {
  if (!Number.isFinite(r.check)) return '';
  const d = fixed(r.check, 2);
  return `calc ${fixed(r.calc.dist, 2)}, diff ${d.startsWith('-') ? d : `+${d}`}`;
}

/** Control tie sheet as plain text. */
export function tieSheetText(cp, { units = 'ft', dirMode = 'bearing', jobLine = '' } = {}) {
  const L = [`CONTROL POINT ${cp.name || ''}`.trim()];
  if (jobLine) L.push(jobLine);
  if (cp.mark) L.push(`Mark: ${cp.mark}`);
  if (has(cp.n) || has(cp.e)) L.push(`N ${cp.n || '-'}   E ${cp.e || '-'}${has(cp.z) ? `   Elev ${cp.z}` : ''}`);
  else if (has(cp.z)) L.push(`Elev ${cp.z}`);
  if (cp.location) L.push(`Location: ${cp.location}`);
  if (cp.geo) L.push(`Lat/long: ${geoText(cp.geo, units)}`);
  L.push('', 'TIES');
  let anyCalc = false;
  (cp.ties || []).filter((t) => has(t.object) || has(t.dist) || tieInverse(cp, t)).forEach((t, i) => {
    const r = resolveTie(cp, t);
    const dirText = tieDirText(t, r, dirMode);
    const tags = [];
    if (r.distSrc === 'computed') { tags.push('calc'); anyCalc = true; }
    const chk = tieCheckText(r);
    if (chk) { tags.push(chk); anyCalc = true; }
    if (has(t.pt)) tags.push(`to pt ${String(t.pt).trim()}`);
    L.push(`${i + 1}. ${t.object || 'Object'}: ${Number.isFinite(r.dist) ? `${fixed(r.dist, 2)} ${units}` : '-'}${dirText ? `  ${dirText}` : ''}${tags.length ? `  (${tags.join('; ')})` : ''}`);
  });
  if (anyCalc) L.push('calc = computed by inverse from coordinates; diff = measured minus calc');
  if (cp.notes) L.push('', `Notes: ${cp.notes}`);
  return L.join('\n');
}
