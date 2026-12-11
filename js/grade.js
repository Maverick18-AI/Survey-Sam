// Grade staking: design grade at a stake, cut or fill from the shot, and what to
// write on the lath. Pure functions with no page code, so they can be tested in Node.
//
// Sign rule: cutFill = design − shot elevation.
//   positive -> FILL (ground is below grade), negative -> CUT (ground is above grade).
// An offset stake carries the cut or fill from the stake to the design point it
// references (centerline, edge of pavement...), the way crews mark offset hubs.
//
// Stations: feet jobs use 100 ft stations (1+25.50), meter jobs 1000 m stations (0+025.500).
import { fixed } from './num.js';
import { feetInches } from './sewer.js';

const has = (v) => v != null && String(v).trim() !== '';
// Differences of near-equal elevations carry binary noise (102.625 − 102.62 is
// 0.004999…), which would round the wrong way at a half. Inputs have far fewer
// than 9 decimals, so snapping to 1e-9 removes the noise and nothing real.
const clean = (v) => (Number.isFinite(v) ? Math.round(v * 1e9) / 1e9 : v);
const toNum = (v) => (has(v) ? Number(String(v).replace(/,/g, '').trim()) : NaN);

/** Where the cut or fill is measured from at the stake, and its lath abbreviation. */
export const GRADE_FROM = {
  ground: { label: 'Ground at the stake', lath: '' },
  hub: { label: 'Top of hub', lath: 'FR TOH' },
  mark: { label: 'Mark on the lath', lath: 'FR MARK' },
};

/** Rounding choices for the cut or fill, by job units. */
export const GRADE_ROUND = {
  ft: [['2', '0.01 ft'], ['1', '0.1 ft'], ['ftin', 'Feet and inches']],
  m: [['3', '0.001 m'], ['2', '0.01 m']],
};

const stationBase = (units) => (units === 'm' ? 1000 : 100);

/**
 * Read a station: '1+25.50', '125.5', '-0+50', or for meters '0+025.500'.
 * The part after + must be less than one full station. NaN if it isn't a station.
 */
export function parseStation(text, units = 'ft') {
  if (!has(text)) return NaN;
  const s = String(text).replace(/\s+/g, '').replace(/^STA\.?/i, '');
  const base = stationBase(units);
  let m = s.match(/^([+-]?)(\d+)\+(\d+(?:\.\d*)?|\.\d+)$/);
  if (m) {
    const b = Number(m[3]);
    if (b >= base) return NaN;
    const v = Number(m[2]) * base + b;
    return m[1] === '-' ? -v : v;
  }
  m = s.match(/^[+-]?(\d+(\.\d*)?|\.\d+)$/);
  return m ? Number(s) : NaN;
}

/** Write a station: 125.5 -> '1+25.50' (ft), 25.5 -> '0+025.500' (m). */
export function formatStation(v, units = 'ft') {
  if (!Number.isFinite(v)) return '—';
  const base = stationBase(units), d = units === 'm' ? 3 : 2, w = units === 'm' ? 3 : 2;
  const t = fixed(Math.abs(v), d);             // round first so 99.999 becomes 1+00.00
  const [whole, frac] = t.split('.');
  const n = BigInt(whole), b = BigInt(base);
  const neg = v < 0 && Number(t) !== 0;
  return `${neg ? '-' : ''}${n / b}+${String(n % b).padStart(w, '0')}.${frac}`;
}

/**
 * Read an offset: '10 L', '10LT', 'L10', '12.5 RT', '-10' (left), '10' (no side).
 * Blank is a stake on the line. dist is NaN when it can't be read.
 */
export function parseOffset(text) {
  if (!has(text)) return { dist: 0, side: '' };
  const s = String(text).toUpperCase().replace(/\s+/g, '').replace(/LEFT/g, 'L').replace(/RIGHT/g, 'R').replace(/'|FT|M$/g, '');
  let m = s.match(/^(LT?|RT?)(\d+(?:\.\d*)?|\.\d+)$/) || s.match(/^(\d+(?:\.\d*)?|\.\d+)(LT?|RT?)$/);
  if (m) {
    const [a, b] = /^\d|^\./.test(m[1]) ? [m[1], m[2]] : [m[2], m[1]];
    return { dist: Number(a), side: b[0] };
  }
  m = s.match(/^([+-]?)(\d+(?:\.\d*)?|\.\d+)$/);
  if (!m) return { dist: NaN, side: '' };
  return { dist: Number(m[2]), side: m[1] === '-' ? 'L' : m[1] === '+' ? 'R' : '' };
}

/** Profile points with a station and elevation, in station order, and the grade (%) of each leg. */
export function profileLegs(points, units = 'ft') {
  const pts = (points || [])
    .map((p) => ({ sta: parseStation(p.sta, units), elev: toNum(p.elev) }))
    .filter((p) => Number.isFinite(p.sta) && Number.isFinite(p.elev))
    .sort((a, b) => a.sta - b.sta);
  const legs = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    legs.push({ from: a, to: b, grade: b.sta === a.sta ? NaN : ((b.elev - a.elev) / (b.sta - a.sta)) * 100 });
  }
  return { pts, legs };
}

/**
 * Design elevation at a station.
 * design.mode 'grade': elev at station sta, rising at grade % (blank grade = flat, any station).
 * design.mode 'profile': straight grades between design.points, no extrapolation past the ends.
 * Returns { elev } or { elev: NaN, error }.
 */
export function designElevation(design, sta, units = 'ft') {
  const d = design || {};
  if (d.mode === 'profile') {
    const { pts } = profileLegs(d.points, units);
    if (!pts.length) return { elev: NaN, error: 'Enter the design profile' };
    if (!Number.isFinite(sta)) return { elev: NaN, error: 'Enter a station, or a design elevation for this stake' };
    if (pts.length === 1) return pts[0].sta === sta ? { elev: pts[0].elev } : { elev: NaN, error: 'Add a second profile point to carry grade' };
    const lo = pts[0], hi = pts[pts.length - 1];
    if (sta < lo.sta || sta > hi.sta) return { elev: NaN, error: `Station is off the profile (${formatStation(lo.sta, units)} to ${formatStation(hi.sta, units)})` };
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      if (sta <= b.sta) {
        if (b.sta === a.sta) return { elev: b.elev };
        return { elev: clean(a.elev + ((b.elev - a.elev) * (sta - a.sta)) / (b.sta - a.sta)) };
      }
    }
    return { elev: hi.elev };
  }
  const e0 = toNum(d.elev);
  if (!Number.isFinite(e0)) return { elev: NaN, error: 'Enter the design elevation' };
  const g = has(d.grade) ? toNum(d.grade) : 0;
  if (!Number.isFinite(g)) return { elev: NaN, error: 'The grade is not a number' };
  if (g === 0) return { elev: e0 };
  const s0 = parseStation(d.sta, units);
  if (!Number.isFinite(s0)) return { elev: NaN, error: 'Enter the station of the design elevation' };
  if (!Number.isFinite(sta)) return { elev: NaN, error: 'Enter a station, or a design elevation for this stake' };
  return { elev: clean(e0 + (g / 100) * (sta - s0)) };
}

/** HI from a direct entry, or benchmark elevation plus backsight. */
export function gradeHI(g) {
  const hi = toNum(g.hi);
  if (Number.isFinite(hi)) return hi;
  const bm = toNum(g.bm), bs = toNum(g.bs);
  return Number.isFinite(bm) && Number.isFinite(bs) ? clean(bm + bs) : NaN;
}

const defaultRound = (units) => (units === 'm' ? '3' : '2');

/**
 * Cut or fill as crews write it: 'C 2.35', 'F 0.48', 'ON GRADE',
 * or in feet and inches 'C 2\' 4-1/4"'. Zero after rounding is on grade.
 */
export function cutFillText(cf, units = 'ft', round) {
  if (!Number.isFinite(cf)) return '—';
  const r = (GRADE_ROUND[units === 'm' ? 'm' : 'ft'].some(([k]) => k === round) ? round : defaultRound(units));
  const a = Math.abs(cf);
  const t = r === 'ftin' ? feetInches(a) : fixed(a, Number(r));
  const zero = r === 'ftin' ? Math.round(a * 96) === 0 : Number(t) === 0;
  if (zero) return 'ON GRADE';
  return `${cf < 0 ? 'C' : 'F'} ${t}`;
}

/** A length for the lath with no trailing zeros: 10 -> "10'", 12.5 -> "12.5'", 3 m -> '3 M' */
function lathLength(v, units) {
  const t = fixed(v, units === 'm' ? 3 : 2).replace(/\.?0+$/, '');
  return units === 'm' ? `${t} M` : `${t}'`;
}

/** The lines to write on the lath, top to bottom. */
export function lathLines(row, g, units = 'ft') {
  const L = [];
  if (Number.isFinite(row.staValue)) L.push(`STA ${formatStation(row.staValue, units)}`);
  else if (has(row.sta)) L.push(String(row.sta).trim().toUpperCase());
  const off = row.offset || { dist: 0 };
  const to = has(row.to) ? String(row.to).trim().toUpperCase() : '';
  if (off.dist > 0) {
    L.push(`O/S ${lathLength(off.dist, units)}${off.side ? ` ${off.side}T` : ''}`);
    if (to) L.push(`TO ${to}`);
  } else if (to) L.push(to);
  if (g.lathElev && Number.isFinite(row.design)) L.push(`GR ${fixed(row.design, units === 'm' ? 3 : 2)}`);
  L.push(row.cfText);
  const from = GRADE_FROM[g.from]?.lath;
  if (from && row.cfText !== '—') L.push(from);
  return L;
}

/**
 * Work the whole grade sheet.
 * g = { design: { mode, elev, sta, grade, points }, shots: 'elev' | 'rod', hi | bm + bs,
 *       from, round, lathElev, stakes: [{ sta, off, to, design, shot, note }] }
 */
export function computeGradeSheet(g, units = 'ft') {
  const u = units === 'm' ? 'm' : 'ft';
  const rod = g.shots === 'rod';
  const hi = rod ? gradeHI(g) : NaN;
  const round = g.round || defaultRound(u);
  const rows = [];
  (g.stakes || []).forEach((s, i) => {
    if (![s.sta, s.off, s.to, s.design, s.shot].some(has)) return;
    const staValue = parseStation(s.sta, u);
    const offset = parseOffset(s.off);
    const row = { i, sta: s.sta, staValue, offset, to: s.to, note: s.note, design: NaN, designFrom: '', shot: toNum(s.shot), shotElev: NaN, gradeRod: NaN, cutFill: NaN, error: '' };
    if (has(s.design)) {
      row.design = toNum(s.design); row.designFrom = 'typed';
      if (!Number.isFinite(row.design)) row.error = 'The design elevation is not a number';
    } else {
      const d = designElevation(g.design, staValue, u);
      row.design = d.elev; row.designFrom = 'design';
      if (d.error) row.error = has(s.sta) && !Number.isFinite(staValue) ? 'Not a station: type a design elevation for this stake' : d.error;
    }
    if (!Number.isFinite(offset.dist)) row.error = row.error || 'The offset should read like 10 L, 10 R or -10';
    if (rod) {
      if (!Number.isFinite(hi)) row.error = row.error || 'Enter the HI, or the benchmark and backsight';
      else {
        row.shotElev = clean(hi - row.shot);
        row.gradeRod = clean(hi - row.design);
      }
    } else row.shotElev = row.shot;
    if (!has(s.shot)) row.error = row.error || (rod ? 'Enter the rod reading' : 'Enter the shot elevation');
    else if (!Number.isFinite(row.shot)) row.error = row.error || 'The shot is not a number';
    if (!row.error) row.cutFill = clean(row.design - row.shotElev);
    row.cfText = cutFillText(row.cutFill, u, round);
    row.lath = row.error ? [] : lathLines(row, g, u);
    rows.push(row);
  });
  const done = rows.filter((r) => Number.isFinite(r.cutFill));
  const onGrade = done.filter((r) => r.cfText === 'ON GRADE');
  const cuts = done.filter((r) => r.cfText.startsWith('C'));
  const fills = done.filter((r) => r.cfText.startsWith('F'));
  return {
    units: u, rod, hi, round, rows,
    legs: g.design?.mode === 'profile' ? profileLegs(g.design.points, u).legs : [],
    summary: {
      stakes: done.length, cuts: cuts.length, fills: fills.length, onGrade: onGrade.length,
      maxCut: cuts.length ? Math.max(...cuts.map((r) => -r.cutFill)) : NaN,
      maxFill: fills.length ? Math.max(...fills.map((r) => r.cutFill)) : NaN,
    },
  };
}
