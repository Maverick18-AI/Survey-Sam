// Field notes and control tie helpers (pure functions, no page code).
import { parseDirection, formatDirection, norm360 } from './angles.js';
import { forward } from './cogo.js';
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

/**
 * Ties as plan offsets from the control point, for drawing a sketch.
 * Ties without a usable direction are spread evenly around the point so they still show.
 */
export function tieGeometry(ties) {
  const usable = ties.filter((t) => Number(t.dist) > 0);
  const out = [];
  let spread = 0;
  const unknown = usable.filter((t) => !Number.isFinite(parseTieDirection(t.dir).az)).length;
  for (const t of usable) {
    let { az, approx } = parseTieDirection(t.dir);
    let guessed = false;
    if (!Number.isFinite(az)) { az = norm360(45 + (360 / Math.max(unknown, 1)) * spread++); guessed = true; }
    const p = forward({ n: 0, e: 0 }, az, Number(t.dist));
    out.push({ ...t, az, approx, guessed, n: p.n, e: p.e, distValue: Number(t.dist) });
  }
  return out;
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
  (cp.ties || []).filter((t) => has(t.object) || has(t.dist)).forEach((t, i) => {
    const { az, approx } = parseTieDirection(t.dir);
    const dirText = Number.isFinite(az) ? (approx ? String(t.dir).toUpperCase() : formatDirection(az, dirMode)) : '';
    L.push(`${i + 1}. ${t.object || 'Object'}: ${has(t.dist) ? `${fixed(Number(t.dist), 2)} ${units}` : '-'}${dirText ? `  ${dirText}` : ''}`);
  });
  if (cp.notes) L.push('', `Notes: ${cp.notes}`);
  return L.join('\n');
}
