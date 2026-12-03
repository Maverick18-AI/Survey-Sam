// Sewer and storm structure measure downs.
//
// A structure (manhole, catch basin, inlet) has a rim elevation and a list of
// pipes. For each pipe the crew measures down from the rim to the invert.
// The sheet works out every invert elevation, the structure depth, and, when
// a pipe names the structure at its other end, the slope and flow direction.

export class SewerError extends Error {}

const has = (v) => v != null && String(v).trim() !== '';

/**
 * Read a measure down. Accepts decimal feet or metres ("6.42"), or feet and inches:
 *   6'5"   6' 5 1/2"   6-5   6-5-1/2   6 5 1/2   6ft 5in
 * Feet and inches are only allowed for feet jobs. Returns NaN when unreadable.
 */
export function parseMeasure(text, units = 'ft') {
  if (!has(text)) return NaN;
  const s = String(text).trim().toLowerCase();
  if (/^\d+(\.\d+)?$/.test(s)) return parseFloat(s);
  if (units !== 'ft') return NaN;
  const m = s
    .replace(/feet|foot|ft|'|’/g, ' ')
    .replace(/inches|inch|in|"|”/g, ' ')
    .replace(/-/g, ' ')
    .trim()
    .split(/\s+/);
  if (!m.length || m.length > 3) return NaN;
  const ft = Number(m[0]);
  if (!Number.isInteger(ft) || ft < 0) return NaN;
  let inches = 0;
  for (const part of m.slice(1)) {
    if (/^\d+\/\d+$/.test(part)) {
      const [a, b] = part.split('/').map(Number);
      if (!b || a >= b) return NaN;
      inches += a / b;
    } else if (/^\d+(\.\d+)?$/.test(part)) {
      inches += Number(part);
    } else return NaN;
  }
  if (inches >= 12) return NaN;
  return ft + inches / 12;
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
  const rim = has(st.rim) ? Number(st.rim) : rimOverride;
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
      let length = Number(p.length);
      if (!(length > 0) && farPipe) length = Number(farPipe.length);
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

const norm = (s) => String(s ?? '').trim().toUpperCase();
