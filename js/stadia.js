// Stadia: distance from the rod interval read between the top and bottom
// stadia hairs.
//
//   s = |top − bottom|                       rod intercept
//   D = K·s·cos α + C                        distance along the line of sight (rod plumb)
//   H = K·s·cos²α + C·cos α                  horizontal distance
//   V = ½·K·s·sin 2α + C·sin α               vertical distance, instrument to middle hair
//
// α is the vertical angle (up is +). A zenith angle z gives α = 90° − z.
// K is the stadia interval factor (almost always 100) and C the stadia constant
// (0 for internal-focusing instruments, about 1 ft for old external-focusing ones).

export class StadiaError extends Error {}

export const STADIA_DEFAULTS = { K: 100, C: 0 };

/** How far the middle hair may sit from the mean of the top and bottom hairs. */
export const midTolerance = (units) => (units === 'm' ? 0.003 : 0.01);

/**
 * FGCS 1984 differential leveling field procedures, in metres: largest
 * difference between backsight and foresight lengths per setup and per section
 * (cumulative), and the longest sight allowed.
 */
export const BALANCE = {
  first1: { setup: 2, section: 4, sight: 50 },
  first2: { setup: 5, section: 10, sight: 60 },
  second1: { setup: 5, section: 10, sight: 60 },
  second2: { setup: 10, section: 10, sight: 70 },
  third: { setup: 10, section: 10, sight: 90 },
};
/** The balance limits for a level run's order, in the job's units. */
export function balanceLimits(order, units) {
  const b = BALANCE[order] || BALANCE.third;
  const f = units === 'm' ? 1 : 1 / 0.3048;
  return { setup: b.setup * f, section: b.section * f, sight: b.sight * f, order: BALANCE[order] ? order : 'third' };
}

const num = (v) => {
  if (typeof v === 'number') return v;
  if (v == null || String(v).trim() === '') return NaN;
  return Number(String(v).replace(/,/g, ''));
};
const has = (v) => v != null && String(v).trim() !== '';
const RAD = Math.PI / 180;

/**
 * Reduce one stadia reading.
 * @param {object} o
 * @param {number|string} o.top     top hair rod reading
 * @param {number|string} o.bottom  bottom hair rod reading
 * @param {number|string} [o.middle] middle hair rod reading, for the check
 * @param {number|string} [o.K=100] stadia interval factor
 * @param {number|string} [o.C=0]   stadia constant
 * @param {number} [o.angle]        vertical angle in degrees (or zenith angle, see angleKind)
 * @param {'vertical'|'zenith'} [o.angleKind='vertical']
 * @param {'ft'|'m'} [o.units='ft']
 */
export function stadia(o) {
  const top = num(o.top), bottom = num(o.bottom);
  if (!Number.isFinite(top) || !Number.isFinite(bottom)) throw new StadiaError('Enter the top and bottom hair readings.');
  const K = has(o.K) ? num(o.K) : STADIA_DEFAULTS.K;
  const C = has(o.C) ? num(o.C) : STADIA_DEFAULTS.C;
  if (!(K > 0)) throw new StadiaError('The stadia factor K must be a positive number (usually 100).');
  if (!Number.isFinite(C)) throw new StadiaError('The stadia constant C must be a number (0 for most instruments).');
  const s = Math.abs(top - bottom);
  if (s === 0) throw new StadiaError('The top and bottom hairs read the same. Check the readings.');

  let alpha = 0;
  if (o.angle != null && !(typeof o.angle === 'string' && !o.angle.trim())) {
    const a = num(o.angle);
    if (!Number.isFinite(a)) throw new StadiaError('The angle is not a number.');
    alpha = o.angleKind === 'zenith' ? 90 - a : a;
    if (Math.abs(alpha) >= 90) throw new StadiaError(o.angleKind === 'zenith' ? 'A zenith angle must be between 0° and 180°.' : 'A vertical angle must be between −90° and +90°.');
  }
  const ar = alpha * RAD;
  const slope = K * s * Math.cos(ar) + C;
  const horizontal = K * s * Math.cos(ar) ** 2 + C * Math.cos(ar);
  const vertical = 0.5 * K * s * Math.sin(2 * ar) + C * Math.sin(ar);

  const mean = (top + bottom) / 2;
  const middle = num(o.middle);
  const midDiff = Number.isFinite(middle) ? middle - mean : NaN;
  const tol = midTolerance(o.units);
  const midOk = Number.isFinite(midDiff) ? Math.abs(midDiff) <= tol + 1e-12 : null;
  return { intercept: s, K, C, alpha, slope, horizontal, vertical, mean, middle: Number.isFinite(middle) ? middle : NaN, midDiff, midOk, tolerance: tol };
}

/**
 * Elevation of the rod point from a stadia shot:
 * station elevation + instrument height + V − rod reading (middle hair, or the
 * mean of the top and bottom hairs when no middle hair was read).
 */
export function stadiaElevation(r, staElev, instHeight) {
  const z = num(staElev), hi = has(instHeight) ? num(instHeight) : 0;
  if (!Number.isFinite(z) || !Number.isFinite(hi)) return NaN;
  const rod = Number.isFinite(r.middle) ? r.middle : r.mean;
  return z + hi + r.vertical - rod;
}

/**
 * Sight distances for a level book from optional stadia hairs. The level line
 * is horizontal, so each distance is K·s + C. Every row may carry the hairs for
 * its backsight (bT, bB) and for its foresight or side shot (fT, fB); the
 * middle hair is the BS, FS or IS reading itself.
 * @param {Array} rows reduced rows from computeLevel, each with src (the raw row)
 * @returns {null|object} null when no hairs were entered
 */
export function levelStadia(rows, { K, C, units, order } = {}) {
  const any = rows.some((x) => ['bT', 'bB', 'fT', 'fB'].some((k) => has(x.src?.[k])));
  if (!any) return null;
  const tol = midTolerance(units);
  const lim = balanceLimits(order, units);
  const pair = (x, t, b, mid, what) => {
    const T = x.src?.[t], B = x.src?.[b];
    if (!has(T) && !has(B)) return null;
    if (!has(T) || !has(B)) return { error: `${x.sta}: enter both the top and bottom hairs for the ${what}.` };
    if (!Number.isFinite(num(T)) || !Number.isFinite(num(B))) return { error: `${x.sta}: a ${what} stadia hair is not a number.` };
    try {
      const r = stadia({ top: T, bottom: B, middle: mid, K, C, units });
      return { dist: r.horizontal, midDiff: r.midDiff, midOk: r.midOk };
    } catch (e) {
      return { error: `${x.sta}: ${e.message}` };
    }
  };
  const errors = [];
  rows.forEach((x) => {
    x.bsStadia = x.bs != null ? pair(x, 'bT', 'bB', x.bs, 'backsight') : null;
    const fore = x.fs != null ? x.fs : x.is;
    x.fsStadia = fore != null ? pair(x, 'fT', 'fB', fore, x.fs != null ? 'foresight' : 'side shot') : null;
    for (const p of [x.bsStadia, x.fsStadia]) if (p?.error) errors.push(p.error);
  });

  // Pair each setup's backsight with its foresight to check the balance
  const setups = [];
  let open = null;
  rows.forEach((x) => {
    if (x.fs != null && open) {
      const bs = open.bsStadia?.dist, fs = x.fsStadia?.dist;
      setups.push({ n: setups.length + 1, from: open.sta, to: x.sta, bs: bs ?? NaN, fs: fs ?? NaN, diff: (bs ?? NaN) - (fs ?? NaN) });
      open = null;
    }
    if (x.bs != null) open = x;
  });
  let cum = 0;
  setups.forEach((s) => {
    cum += s.diff; s.cum = cum;
    s.setupOk = Number.isFinite(s.diff) ? Math.abs(s.diff) <= lim.setup + 1e-9 : null;
    s.cumOk = Number.isFinite(cum) ? Math.abs(cum) <= lim.section + 1e-9 : null;
    s.sightOk = Number.isFinite(s.bs) && Number.isFinite(s.fs) ? Math.max(s.bs, s.fs) <= lim.sight + 1e-9 : null;
  });
  const complete = setups.length > 0 && setups.every((s) => Number.isFinite(s.diff));
  const sumBS = setups.reduce((a, s) => a + (Number.isFinite(s.bs) ? s.bs : 0), 0);
  const sumFS = setups.reduce((a, s) => a + (Number.isFinite(s.fs) ? s.fs : 0), 0);
  const midChecks = rows.flatMap((x) => [x.bsStadia, x.fsStadia]).filter((p) => p && !p.error && p.midOk != null);
  return {
    setups, complete, sumBS, sumFS,
    imbalance: complete ? sumBS - sumFS : NaN,
    length: complete ? sumBS + sumFS : NaN,
    midFails: midChecks.filter((p) => !p.midOk).length,
    midChecked: midChecks.length,
    tolerance: tol, limits: lim, errors,
  };
}

/** Plain text guidance on taking good stadia readings, shared by the screen and the reports. */
export const STADIA_TIPS = [
  'Hold the rod plumb. Use a rod level or have the rod person rock the rod slowly toward and away from the instrument and read the smallest value.',
  'Focus the eyepiece on the crosshairs first, then focus on the rod until there is no parallax (the hairs stay put on the rod when you move your eye).',
  'Read all three hairs: top, middle and bottom, to the same precision (0.01 ft or 0.001 m).',
  'Check that (top + bottom) ÷ 2 matches the middle hair within 0.01 ft (0.003 m). If not, you misread a hair; read all three again.',
  'Interval × K (usually 100) is the distance. C is 0 for modern internal-focusing levels and transits; use the value stamped on older instruments.',
  'If the bottom hair is off the rod or hidden, read the middle and top hairs and double the half interval, then note it in the book.',
  'On a sloping sight from a theodolite or transit, enter the vertical or zenith angle so the slope is reduced to horizontal.',
  'In a level run, keep backsight and foresight lengths about equal at every setup. That cancels collimation error and earth curvature.',
  'Stadia is good to about 1:300 to 1:1,000 (0.3 to 1 ft per 300 ft). Use it for sight balance, run length and topo, not for boundary or control distances.',
];
