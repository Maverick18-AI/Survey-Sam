// Route curves: simple circular horizontal curves and equal-tangent parabolic
// vertical curves, with stakeout tables at a station interval.
//
// Horizontal (R radius, Δ central angle):
//   T = R·tan(Δ/2)   L = R·Δ(rad)   LC = 2R·sin(Δ/2)
//   E = R·(sec(Δ/2) − 1)   M = R·(1 − cos(Δ/2))
//   Degree of curve on a 100 ft base: arc  D = 18000 / (π·R)
//                                     chord sin(D/2) = 50 / R
//   PC = PI − T, PT = PC + L (the PT is NOT PI + T, since the curve is shorter
//   than the two tangents). Deflection from the tangent at the PC to a point
//   l along the arc is δ = l / (2R) radians, and its chord from the PC is 2R·sin δ.
//
// Vertical (grades g1, g2 in percent, horizontal length L, PVI in the middle):
//   elevation x past the PVC: y = yPVC + g1·x + (g2 − g1)·x² / (2L)
//   grade at x: g1 + (g2 − g1)·x / L,  high or low point at x = −g1·L / (g2 − g1)
//   K = L / |A| with A = g2 − g1 in percent, middle ordinate e = A·L / 800.
import { norm360, parseAngle, parseDirection, toRad, toDeg } from './angles.js';

export class CurveError extends Error {}

const num = (v) => (v === '' || v == null ? NaN : Number(String(v).replace(/,/g, '').trim()));
const EPS = 1e-9;

/** Feet stations are 100 ft (12+34.56); metric stations are 1000 m (1+234.567). */
export const stationBase = (units) => (units === 'm' ? 1000 : 100);

/**
 * Read a station as typed: 12+34.56, 1234.56, -0+50, or 1+234.567 on a metric job.
 * Returns the running distance, or NaN.
 */
export function parseStation(text, units = 'ft') {
  if (text == null) return NaN;
  let s = String(text).trim().replace(/\s+/g, '').replace(/,/g, '');
  if (!s) return NaN;
  let neg = false;
  if (s.startsWith('-')) { neg = true; s = s.slice(1); }
  const m = s.match(/^(\d+)\+(\d+(?:\.\d*)?|\.\d+)$/);
  let v;
  if (m) {
    const base = stationBase(units), rest = Number(m[2]);
    if (rest >= base) return NaN;
    v = Number(m[1]) * base + rest;
  } else if (/^(\d+(?:\.\d*)?|\.\d+)$/.test(s)) v = Number(s);
  else return NaN;
  return neg ? -v : v;
}

/** Write a station the way it goes on a stake: 12+34.56 (ft) or 1+234.567 (m). */
export function formatStation(v, units = 'ft', d = 2) {
  if (!Number.isFinite(v)) return '—';
  const base = stationBase(units), digits = units === 'm' ? 3 : 2;
  const p = 10 ** d;
  // Round half away from zero on the decimal value (as num.js fixed does), in whole units of 10^-d
  const n = Math.round(Number(Math.abs(v).toPrecision(15)) * p);
  const B = base * p;
  const whole = Math.floor(n / B), rem = n - whole * B;
  const [ip, fp] = (rem / p).toFixed(d).split('.');
  return `${v < 0 && n > 0 ? '-' : ''}${whole}+${ip.padStart(digits, '0')}${fp ? `.${fp}` : ''}`;
}

/** Even stations strictly between a and b at `step`, with a and b themselves at the ends. */
function stationList(a, b, step) {
  const out = [a];
  if (step > 0) {
    let k = Math.ceil(a / step - EPS);
    if (Math.abs(k * step - a) < 1e-7) k++;
    for (let s = k * step; s < b - 1e-7 && out.length < 2000; s = ++k * step) out.push(s);
  }
  if (b > a + 1e-7) out.push(b);
  return out;
}

export const KNOWN = {
  R: 'Radius', Da: 'Degree of curve (arc)', Dc: 'Degree of curve (chord)', T: 'Tangent', L: 'Curve length',
  LC: 'Long chord', E: 'External', M: 'Middle ordinate',
};

/** The radius from Δ (degrees) and any one other curve part. */
export function radiusFrom(known, value, delta) {
  const h = toRad(delta) / 2;
  switch (known) {
    case 'R': return value;
    case 'Da': return 18000 / (Math.PI * value);
    case 'Dc': if (value >= 180) return NaN; return 50 / Math.sin(toRad(value) / 2);
    case 'T': return value / Math.tan(h);
    case 'L': return value / (2 * h);
    case 'LC': return value / (2 * Math.sin(h));
    case 'E': return value / (1 / Math.cos(h) - 1);
    case 'M': return value / (1 - Math.cos(h));
    default: return NaN;
  }
}

/**
 * Horizontal curve.
 * input: { delta, dir: 'R' | 'L', known, value, stationAt: 'PI' | 'PC', station, interval, units,
 *          piN, piE, backAz }  (strings or numbers; delta and backAz may be typed angles/directions)
 * The coordinates are optional: give the PI and the direction of the back tangent (PC toward PI).
 */
export function horizontalCurve(input) {
  const units = input.units === 'm' ? 'm' : 'ft';
  const delta = typeof input.delta === 'number' ? input.delta : parseAngle(input.delta);
  if (!Number.isFinite(delta) || delta <= 0 || delta >= 180) throw new CurveError('Enter the central angle Δ (the deflection at the PI), more than 0° and less than 180°.');
  const known = KNOWN[input.known] ? input.known : 'R';
  const value = num(input.value);
  if (!(value > 0)) throw new CurveError(`Enter the ${KNOWN[known].toLowerCase()}, greater than zero.`);
  if (known === 'Dc' && value >= 180) throw new CurveError('A chord degree of curve must be less than 180°.');
  const R = radiusFrom(known, value, delta);
  if (!(R > 0) || !Number.isFinite(R)) throw new CurveError('That curve has no real radius.');
  const h = toRad(delta) / 2;
  const T = R * Math.tan(h), L = 2 * R * h, LC = 2 * R * Math.sin(h);
  const E = R * (1 / Math.cos(h) - 1), M = R * (1 - Math.cos(h));
  const Da = 18000 / (Math.PI * R);
  const Dc = R >= 50 ? toDeg(2 * Math.asin(50 / R)) : NaN;
  const right = input.dir !== 'L';

  let stations = null, stakes = [];
  const st = parseStation(input.station, units);
  if (Number.isFinite(st)) {
    const pc = input.stationAt === 'PC' ? st : st - T;
    stations = { PI: pc + T, PC: pc, PT: pc + L, PIplusT: pc + 2 * T };
  }

  // Coordinates, when the PI and back tangent are given
  let coords = null;
  const piN = num(input.piN), piE = num(input.piE);
  const backAz = typeof input.backAz === 'number' ? input.backAz : parseDirection(input.backAz);
  if (Number.isFinite(piN) && Number.isFinite(piE) && Number.isFinite(backAz)) {
    const s = right ? 1 : -1;
    const at = (p, az, d) => ({ n: p.n + d * Math.cos(toRad(az)), e: p.e + d * Math.sin(toRad(az)) });
    const PI = { n: piN, e: piE };
    const PC = at(PI, backAz + 180, T);
    const aheadAz = norm360(backAz + s * delta);
    coords = { PI, PC, PT: at(PI, aheadAz, T), center: at(PC, backAz + s * 90, R), backAz: norm360(backAz), aheadAz, at };
  }

  if (stations) {
    const step = num(input.interval);
    const list = stationList(stations.PC, stations.PT, step > 0 ? step : 0);
    let prev = null;
    stakes = list.map((sta, i) => {
      const arc = Math.min(Math.max(sta - stations.PC, 0), L);
      const defl = toDeg(arc / (2 * R));          // from the back tangent at the PC
      const chord = 2 * R * Math.sin(arc / (2 * R));
      const sub = prev == null ? 0 : 2 * R * Math.sin((arc - prev) / (2 * R));
      prev = arc;
      const label = i === 0 ? 'PC' : i === list.length - 1 ? 'PT' : '';
      const row = { sta, arc, defl, chord, sub, label };
      if (coords) {
        const p = coords.at(coords.PC, coords.backAz + (right ? defl : -defl), chord);
        row.n = p.n; row.e = p.e;
      }
      return row;
    });
  }
  if (coords) delete coords.at;
  return { units, delta, right, known, R, T, L, LC, E, M, Da, Dc, stations, stakes, coords };
}

/** Points along a horizontal curve for a sketch: local x/y with the PC at 0,0 and the back tangent up the y axis. */
export function curveOutline(c, n = 48) {
  const s = c.right ? 1 : -1;
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = (c.L * i) / n, a = t / c.R;
    pts.push([s * c.R * (1 - Math.cos(a)), c.R * Math.sin(a)]);
  }
  const h = toRad(c.delta);
  return { arc: pts, PI: [0, c.T], PT: [s * c.R * (1 - Math.cos(h)), c.R * Math.sin(h)], center: [s * c.R, 0] };
}

/**
 * Vertical curve, equal tangents.
 * input: { g1, g2 (percent), length, pviSta, pviElev, interval, at, units }
 */
export function verticalCurve(input) {
  const units = input.units === 'm' ? 'm' : 'ft';
  const g1 = num(input.g1), g2 = num(input.g2), Lc = num(input.length);
  if (!Number.isFinite(g1) || !Number.isFinite(g2)) throw new CurveError('Enter both grades in percent, such as -2.5 and 3.0.');
  if (!(Lc > 0)) throw new CurveError('Enter the curve length, greater than zero.');
  const pvi = parseStation(input.pviSta, units), yPvi = num(input.pviElev);
  if (!Number.isFinite(pvi)) throw new CurveError('Enter the PVI station, such as 12+50 or 1250.');
  if (!Number.isFinite(yPvi)) throw new CurveError('Enter the PVI elevation.');
  const G1 = g1 / 100, G2 = g2 / 100, A = g2 - g1;
  const pvc = pvi - Lc / 2, pvt = pvi + Lc / 2;
  const yPvc = yPvi - G1 * Lc / 2, yPvt = yPvi + G2 * Lc / 2;
  const elevAt = (sta) => {
    const x = sta - pvc;
    if (x <= 0) return yPvc + G1 * x;
    if (x >= Lc) return yPvt + G2 * (sta - pvt);
    return yPvc + G1 * x + (G2 - G1) * x * x / (2 * Lc);
  };
  const gradeAt = (sta) => {
    const x = sta - pvc;
    if (x <= 0) return g1;
    if (x >= Lc) return g2;
    return g1 + A * x / Lc;
  };
  const tangentAt = (sta) => (sta <= pvi ? yPvi + G1 * (sta - pvi) : yPvi + G2 * (sta - pvi));

  let turning = null;
  if (A !== 0) {
    const x = -g1 * Lc / A;
    if (x > EPS && x < Lc - EPS) turning = { sta: pvc + x, elev: elevAt(pvc + x), kind: A < 0 ? 'high' : 'low' };
  }
  const kind = A < 0 ? 'crest' : A > 0 ? 'sag' : 'straight';
  const step = num(input.interval);
  const rows = stationList(pvc, pvt, step > 0 ? step : 0).map((sta, i, arr) => {
    const elev = elevAt(sta), tan = tangentAt(sta);
    return { sta, tangent: tan, offset: elev - tan, elev, grade: gradeAt(sta), label: i === 0 ? 'PVC' : i === arr.length - 1 ? 'PVT' : Math.abs(sta - pvi) < 1e-7 ? 'PVI' : '' };
  });
  // The PVI and the high/low point go in the table too, in station order
  if (!rows.some((r) => r.label === 'PVI')) rows.push({ sta: pvi, tangent: yPvi, offset: elevAt(pvi) - yPvi, elev: elevAt(pvi), grade: gradeAt(pvi), label: 'PVI' });
  if (turning) {
    const same = rows.find((r) => Math.abs(r.sta - turning.sta) < 1e-7);
    if (same) same.label = same.label ? `${same.label} ${turning.kind === 'high' ? 'High' : 'Low'}` : (turning.kind === 'high' ? 'High' : 'Low');
    else rows.push({ sta: turning.sta, tangent: tangentAt(turning.sta), offset: turning.elev - tangentAt(turning.sta), elev: turning.elev, grade: 0, label: turning.kind === 'high' ? 'High' : 'Low' });
  }
  rows.sort((a, b) => a.sta - b.sta);

  let at = null;
  const atSta = parseStation(input.at, units);
  if (Number.isFinite(atSta)) at = { sta: atSta, elev: elevAt(atSta), grade: gradeAt(atSta), tangent: tangentAt(atSta), onCurve: atSta >= pvc - EPS && atSta <= pvt + EPS };

  return {
    units, g1, g2, A, length: Lc, kind,
    K: A === 0 ? Infinity : Lc / Math.abs(A),
    rate: A / (Lc / 100),                 // percent per 100 ft (or 100 m)
    middle: A * Lc / 800,                 // curve elevation at the PVI minus the PVI
    pvc: { sta: pvc, elev: yPvc }, pvi: { sta: pvi, elev: yPvi }, pvt: { sta: pvt, elev: yPvt },
    turning, rows, at,
  };
}
