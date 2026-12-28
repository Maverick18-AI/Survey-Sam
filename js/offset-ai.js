// Line offsets in plain words: what the AI is asked for, and how its answer
// becomes a proposal for the calculator's boxes. The AI copies numbers and picks
// options. Point lookups, feet and inches, compass sides and all the offset math
// are done here and in offset.js. Nothing is applied until the person says so.
import { computeLineOffsets, LineOffsetError } from './offset.js';
import { parseMeasure } from './sewer.js';

const text = { type: ['string', 'null'] };
const obj = (properties) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const oneOf = (...values) => ({ anyOf: [{ type: 'string', enum: values }, { type: 'null' }] });
const end = obj({ point: text, northing: text, easting: text, elevation: text });

export const OFFSET_SCHEMA = obj({
  line_start: end,
  line_end: end,
  offsets: { type: 'array', items: obj({
    distance: text,
    side: oneOf('left', 'right', 'north', 'south', 'east', 'west'),
    elevation_mode: { type: 'string', enum: ['own', 'follow_line'] },
    elevation: text,
    elevation_at_end: text,
    above_or_below_line: text,
  }) },
  add_to_current: { type: 'boolean' },
  interval: text,
  past_each_end: text,
  other_distances: { type: 'array', items: { type: 'string' } },
  first_point_number: text,
  description: text,
  not_covered: text,
});

export const offsetPrompt = (units) => `You fill in the input boxes of a land surveying line offset calculator from a surveyor's request. The calculator does all the math. You only copy values and pick options.

Rules:
- Copy each number as it was written, digit for digit, including feet and inches such as 2'6". Write number words as digits. Never calculate, convert, round or make up a number.
- Use null for anything the request doesn't say. Don't guess.
- The job is in ${units === 'm' ? 'meters' : 'feet'}. If the request uses another unit, leave that value null and say so in not_covered.
- line_start and line_end: point is the number or name of a saved point. Northing, easting and elevation are only for values typed in the request.
- offsets: one entry per offset. "Both sides" means two entries, left and right. Left and right are facing from the start to the end of the line.
- elevation_mode is "own" unless the request clearly asks for the offset to follow, match or stay a set height above or below the line's own elevation or slope. An offset never takes the line's slope by default.
- For "own": elevation is the offset's elevation, and elevation_at_end is only for a different elevation at the end of the line.
- For "follow_line": above_or_below_line is the height difference, with a minus sign for below.
- add_to_current is true only when the request adds to offsets already entered, such as "also" or "add another".
- interval is a spacing along the line. past_each_end is a distance beyond both ends. other_distances are distances from the start, with a minus sign for before the start.
- not_covered: one short, plain sentence on anything asked for that these boxes can't hold, such as a curve or a percent slope. Otherwise null.`;

const str = (v) => (typeof v === 'string' ? v.trim().slice(0, 60) : '');

/** A length as the boxes want it: numbers stay as written, feet and inches become decimal feet. */
function measure(v, units) {
  const s = str(v);
  if (!s || /^[+-]?[\d.,]+$/.test(s)) return s;
  const m = /^([+-]?)\s*(.*)$/.exec(s), x = parseMeasure(m[2], units);
  return Number.isFinite(x) ? (m[1] === '-' ? '-' : '') + String(+x.toFixed(4)) : s;
}

/** Left or right for a compass side of the line, or '' when the line runs too close to that way to say. */
function compassSide(side, a, b) {
  const dn = Number(b.n) - Number(a.n), de = Number(b.e) - Number(a.e), len = Math.hypot(dn, de);
  if (![a.n, a.e, b.n, b.e].every((v) => String(v ?? '').trim()) || !(len > 0)) return '';
  // The unit vector pointing right of a -> b is (north -de, east dn)
  const toward = { north: -de, south: de, east: dn, west: -dn }[side] / len;
  return Math.abs(toward) < 0.2 ? '' : toward > 0 ? 'R' : 'L';
}

/**
 * Turn the AI's answer into the boxes it would fill, without touching `st`.
 * find(name) looks up a saved point. Returns { next, notes }: `next` holds the
 * whole set of inputs, and `notes` is what the person should check.
 */
export function offsetProposal(answer, st, { units, find }) {
  const notes = [];
  const endOf = (ans, now, label) => {
    const p = str(ans?.point), n = str(ans?.northing), e = str(ans?.easting), z = str(ans?.elevation);
    if (!p && !n && !e) return { ...now, ...(z ? { z, filled: false } : {}) };
    const hit = p ? find(p) : null;
    if (p && !hit && !(n && e)) notes.push(`There is no point ${p} in this job, so the ${label} has no coordinates yet.`);
    const at = (k) => (hit?.[k] != null ? String(hit[k]) : '');
    return { p, n: n || at('n'), e: e || at('e'), z: z || at('z'), filled: !!hit && !n && !e && !z };
  };
  const a = endOf(answer.line_start, st.a, 'start'), b = endOf(answer.line_end, st.b, 'end');
  const add = answer.add_to_current === true;
  const kept = add ? (st.offsets || []).filter((o) => String(o.dist ?? '').trim()) : [];
  const asked = (Array.isArray(answer.offsets) ? answer.offsets : []).slice(0, 20).map((o, i) => {
    const no = kept.length + i + 1, said = str(o?.side).toLowerCase();
    const side = said === 'left' ? 'L' : said === 'right' ? 'R' : ['north', 'south', 'east', 'west'].includes(said) ? compassSide(said, a, b) : '';
    if (!side) notes.push(said ? `Offset ${no}: "${said}" isn't clearly left or right of this line. Pick a side.` : `Offset ${no}: the request doesn't say which side. Pick left or right.`);
    if (!str(o?.distance)) notes.push(`Offset ${no}: no distance was given.`);
    const line = o?.elevation_mode === 'follow_line';
    return { dist: measure(o?.distance, units), side, elev: line ? 'line' : 'own',
      z1: line ? '' : str(o?.elevation), z2: line ? '' : str(o?.elevation_at_end), dz: line ? measure(o?.above_or_below_line, units) : '' };
  });
  const others = (Array.isArray(answer.other_distances) ? answer.other_distances : []).slice(0, 200).map((v) => measure(v, units)).filter(Boolean).join(' ');
  const keep = (v, now) => v || (add || !asked.length ? now ?? '' : '');
  const next = {
    a, b, offsets: asked.length ? [...kept, ...asked] : st.offsets,
    interval: keep(measure(answer.interval, units), st.interval), extend: keep(measure(answer.past_each_end, units), st.extend), others: keep(others, st.others),
    start: str(answer.first_point_number) || st.start || '', code: str(answer.description) || st.code || '',
  };
  if (typeof answer.not_covered === 'string' && answer.not_covered.trim()) notes.unshift(answer.not_covered.trim().slice(0, 300));
  // Let the calculator itself say what it can't use. A missing side is already noted.
  try { notes.push(...computeLineOffsets(next).errors.filter((t) => !/pick left or right\.$/i.test(t))); } catch (e) {
    if (!(e instanceof LineOffsetError)) throw e;
    notes.push(e.message);
  }
  return { next, notes };
}
