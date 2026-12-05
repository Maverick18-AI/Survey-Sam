// Sewer and storm structure measure downs.
//
// A structure (manhole, catch basin, inlet) has a rim elevation and a list of
// pipes. For each pipe the crew measures down from the rim to the invert.
// The sheet works out every invert elevation, the structure depth, and, when
// a pipe names the structure at its other end, the slope and flow direction.

export class SewerError extends Error {}

const has = (v) => v != null && String(v).trim() !== '';

/**
 * Read a measure down. Accepts decimal feet or metres ("6.42", "6.42'", "6.42 ft"),
 * or feet and inches:
 *   6'5"   6' 5 1/2"   6'-5"   6-5   6-5-1/2   6 5 1/2   6ft 5in   5"   5 1/2"
 * Feet and inches are only allowed for feet jobs. Returns NaN when unreadable.
 * Negative values are refused: a measure down is always a distance down from the rim.
 * "6 1/2" with no foot or inch marks is refused because it could mean 6.5 ft or
 * 6 ft 1/2 in; type 6.5 or 6' 1/2" instead.
 */
// Inches: "5", "5.5", "5 1/2", "5-1/2" or just "1/2". A fraction always needs a
// space or dash before it, so "11/16" is eleven sixteenths, never 1 and 1/16.
const INCH = String.raw`(?:(\d+(?:\.\d+)?)(?:\s*[\s-]\s*(\d+)\/(\d+))?|(\d+)\/(\d+))`;
const RE_DEC_FT = /^(\d+(?:\.\d*)?|\.\d+)\s*'?$/;
const RE_INCHES = new RegExp(`^${INCH}\\s*"$`);
const RE_FT_IN = new RegExp(`^(\\d+)\\s*('?)\\s*(?:-|\\s)?\\s*${INCH}\\s*("?)$`);

function inchesOf(whole, a1, b1, a2, b2) {
  const a = a1 ?? a2, b = b1 ?? b2;
  let inches = whole != null ? Number(whole) : 0;
  if (a != null) {
    const num = Number(a), den = Number(b);
    if (!den || num >= den) return NaN;
    if (whole != null && whole.includes('.')) return NaN; // 5.5 1/2 makes no sense
    inches += num / den;
  }
  return inches;
}

export function parseMeasure(text, units = 'ft') {
  if (!has(text)) return NaN;
  const s = String(text).trim().toLowerCase()
    .replace(/[′’‘`]/g, "'").replace(/[″”“]/g, '"').replace(/''/g, '"')
    .replace(/\s*(feet|foot|ft)\b\.?/g, "'").replace(/\s*(inches|inch|in)\b\.?/g, '"');
  if (units !== 'ft') {
    const m = s.match(/^(\d+(?:\.\d*)?|\.\d+)\s*m?$/);
    return m ? parseFloat(m[1]) : NaN;
  }
  let m = s.match(RE_DEC_FT);
  if (m) return parseFloat(m[1]);
  m = s.match(RE_INCHES);
  if (m) {
    const inches = inchesOf(m[1], m[2], m[3], m[4], m[5]);
    return inches < 12 ? inches / 12 : NaN;
  }
  m = s.match(RE_FT_IN);
  if (m) {
    const [, ft, footMark, whole, a1, b1, a2, b2, inchMark] = m;
    // Bare "6 1/2" or "6-1/2": no marks and no whole inches, so it is ambiguous
    if (whole == null && !footMark && !inchMark) return NaN;
    const inches = inchesOf(whole, a1, b1, a2, b2);
    if (!(inches < 12)) return NaN;
    return Number(ft) + inches / 12;
  }
  return NaN;
}

/** 6.427 ft -> 6' 5-1/8" (nearest 1/8 inch). */
export function feetInches(ft) {
  if (!Number.isFinite(ft)) return '—';
  const neg = ft < 0;
  let eighths = Math.round(Math.abs(ft) * 96);
  const f = Math.floor(eighths / 96);
  eighths -= f * 96;
  const inch = Math.floor(eighths / 8);
  let frac = eighths - inch * 8;
  let fracText = '';
  if (frac) {
    let n = frac, d = 8;
    while (n % 2 === 0) { n /= 2; d /= 2; }
    fracText = `-${n}/${d}`;
  }
  return `${neg ? '-' : ''}${f}' ${inch}${fracText}"`;
}

/**
 * Reduce one structure.
 * @param {object} st { name, rim, sump, pipes: [{ dir, size, material, md, to, length, notes }] }
 * @param {'ft'|'m'} units
 * @param {number} rimOverride rim elevation from a saved point, used when the rim field is blank
 */
export function computeStructure(st, units = 'ft', rimOverride = NaN) {
  const rim = has(st.rim) ? Number(String(st.rim).replace(/,/g, '').trim()) : rimOverride;
  const rimSource = has(st.rim) ? 'entered' : Number.isFinite(rimOverride) ? 'point' : 'none';
  const pipes = (st.pipes || []).map((p, i) => {
    const md = parseMeasure(p.md, units);
    const bad = has(p.md) && !Number.isFinite(md);
    const inv = Number.isFinite(rim) && Number.isFinite(md) ? rim - md : NaN;
    return { ...p, index: i, mdValue: md, mdBad: bad, invert: inv };
  });
  const sumpMd = parseMeasure(st.sump, units);
  const sumpElev = Number.isFinite(rim) && Number.isFinite(sumpMd) ? rim - sumpMd : NaN;
  const mds = pipes.map((p) => p.mdValue).filter(Number.isFinite);
  if (Number.isFinite(sumpMd)) mds.push(sumpMd);
  const depth = mds.length ? Math.max(...mds) : NaN;
  const inverts = pipes.map((p) => p.invert).filter(Number.isFinite);
  const lowInvert = inverts.length ? Math.min(...inverts) : NaN;
  return { name: st.name, rim, rimSource, pipes, sumpMd, sumpElev, depth, lowInvert, hasRim: Number.isFinite(rim) };
}

/**
 * Connect pipes between structures. A pipe at A that names B in "to" and a pipe at B
 * that names A make one run. If only one end names the other, the run is listed
 * without a slope and says what is missing.
 *
 * @param {object[]} reduced output of computeStructure for every structure
 * @param {function} lengthOf (nameA, nameB) => horizontal distance from saved points, or NaN
 */
export function pipeRuns(reduced, lengthOf = () => NaN) {
  const byName = new Map(reduced.map((s) => [norm(s.name), s]));
  const seen = new Set();
  const runs = [];
  for (const s of reduced) {
    for (const p of s.pipes) {
      if (!has(p.to)) continue;
      const other = byName.get(norm(p.to));
      const key = [norm(s.name), norm(p.to)].sort().join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      let farPipe = null;
      if (other) {
        farPipe = other.pipes.find((q) => norm(q.to) === norm(s.name)) || null;
      }
      const invA = p.invert, invB = farPipe ? farPipe.invert : NaN;
      let length = toNum(p.length);
      if (!(length > 0) && farPipe) length = toNum(farPipe.length);
      if (!(length > 0)) length = lengthOf(s.name, p.to);
      const fall = Number.isFinite(invA) && Number.isFinite(invB) ? invA - invB : NaN;
      const slope = Number.isFinite(fall) && length > 0 ? Math.abs(fall) / length : NaN;
      let from = s.name, to = p.to, upInv = invA, downInv = invB;
      if (Number.isFinite(fall) && fall < 0) { from = p.to; to = s.name; upInv = invB; downInv = invA; }
      runs.push({
        from, to, upInv, downInv,
        size: p.size || farPipe?.size || '', material: p.material || farPipe?.material || '',
        length: length > 0 ? length : NaN,
        fall: Number.isFinite(fall) ? Math.abs(fall) : NaN,
        slope,
        missing: !other ? `No structure named ${p.to} on this sheet` : !farPipe ? `${other.name} has no pipe pointing back to ${s.name}` : null,
        flat: Number.isFinite(fall) && Math.abs(fall) < 1e-9,
      });
    }
  }
  return runs;
}

const toNum = (v) => (has(v) ? Number(String(v).replace(/,/g, '').trim()) : NaN);
const norm = (s) => String(s ?? '').trim().toUpperCase();
