// Least squares adjustment of a traverse.
//
// Every measurement (each distance, each angle, each direction) is an
// observation with its own standard error. The adjustment finds the
// coordinates that make the weighted sum of squared residuals as small as
// possible, by Gauss-Newton iteration on the linearized observation equations
// (the parametric, or "observation equation", method in Ghilani's Adjustment
// Computations, ch. 15-16).
//
// Weights: angle and direction  sigma = the angle setting, in seconds
//          distance             sigma = sqrt(c^2 + (ppm * d / 1e6)^2)
//
// Datum: the start point is held fixed, and so is the closing point of a
// connecting traverse. An interior-angle loop has no measured orientation, so
// the bearing of the first course is held exactly (the second station can
// only slide along that line).
import { parseAngle, parseDirection, norm360, toRad, toDeg } from './angles.js';
import { computeTraverse, TraverseError } from './traverse.js';
import { polygonArea } from './cogo.js';

export const LSQ_DEFAULTS = { sigmaAngle: 5, sigmaDist: { ft: 0.01, m: 0.003 }, ppm: 3 };

const num = (v) => (typeof v === 'number' ? v : v == null || String(v).trim() === '' ? NaN : Number(String(v).replace(/,/g, '')));
const wrapPi = (a) => { let x = a % (2 * Math.PI); if (x > Math.PI) x -= 2 * Math.PI; if (x < -Math.PI) x += 2 * Math.PI; return x; };
const SEC = Math.PI / 648000; // one second of arc, in radians

/**
 * @param {object} t      traverse record, as computeTraverse takes it
 * @param {object} opts   { sigmaAngle (seconds), sigmaDist (units), ppm, units: 'ft'|'m' }
 */
export function leastSquaresTraverse(t, opts = {}) {
  const units = opts.units === 'm' ? 'm' : 'ft';
  const sA = num(opts.sigmaAngle) > 0 ? num(opts.sigmaAngle) : LSQ_DEFAULTS.sigmaAngle;
  const sC = num(opts.sigmaDist) >= 0 && String(opts.sigmaDist ?? '').trim() !== '' ? num(opts.sigmaDist) : LSQ_DEFAULTS.sigmaDist[units];
  const ppm = num(opts.ppm) >= 0 && String(opts.ppm ?? '').trim() !== '' ? num(opts.ppm) : LSQ_DEFAULTS.ppm;

  // Validates the input the same way the rest of the app does, and gives starting coordinates
  const base = computeTraverse({ ...t, adjust: 'compass' });
  const kind = base.kind, method = base.method;
  const rows = (t.rows || []).filter((r) => r && (String(r.dist ?? '').trim() !== '' || String(r.angle ?? '').trim() !== '' || String(r.dir ?? '').trim() !== ''));
  const n = rows.length;

  // Stations: 0..n-1 for a loop (course i runs i -> i+1, the last back to 0); 0..n for a connecting traverse
  const st = [];
  const names = [base.courses[0].from, ...base.courses.map((c) => c.to)];
  st.push({ name: names[0], n: num(t.startN), e: num(t.startE), fixed: true });
  for (let i = 1; i < n; i++) st.push({ name: names[i], n: base.courses[i - 1].n, e: base.courses[i - 1].e });
  if (kind === 'connecting') st.push({ name: names[n], n: num(t.endN), e: num(t.endE), fixed: true });
  const to = (i) => (kind === 'loop' ? (i + 1) % n : i + 1);
  const from = (i) => i;

  const obs = [];
  const dist = (i, d) => obs.push({ type: 'dist', i: from(i), j: to(i), value: d, sigma: Math.sqrt(sC ** 2 + (ppm * d * 1e-6) ** 2) });
  const azObs = (i, j, deg, label) => obs.push({ type: 'az', i, j, value: toRad(norm360(deg)), sigma: sA * SEC, label });
  const angObs = (b, at, f, deg, neg = false) => obs.push({ type: 'angle', b, at, f, value: toRad(norm360(deg)), sigma: sA * SEC, neg });

  rows.forEach((r, i) => dist(i, num(r.dist)));
  if (method === 'interior') {
    const sign = t.turn === 'ccw' ? 1 : -1;
    const firstAz = parseDirection(t.firstDir);
    // Modeled as a clockwise turn; `neg` reports it back as the interior angle the crew read
    rows.forEach((r, i) => angObs((i - 1 + n) % n, i, (i + 1) % n, sign * parseAngle(r.angle), sign < 0));
    // Hold the first course's bearing: station 1 slides along that line
    const u = toRad(firstAz);
    st[1].line = { dn: Math.cos(u), de: Math.sin(u), n0: st[0].n, e0: st[0].e };
    st[1].s = (st[1].n - st[0].n) * Math.cos(u) + (st[1].e - st[0].e) * Math.sin(u);
  } else if (method === 'anglesRight') {
    const bsAz = parseDirection(t.bsDir);
    azObs(0, to(0), bsAz + parseAngle(rows[0].angle), 'from backsight');
    for (let i = 1; i < n; i++) angObs(i - 1, i, to(i), parseAngle(rows[i].angle));
    const ca = String(t.closeAngle ?? '').trim();
    if (kind === 'loop' && ca) azObs(0, n - 1, bsAz - parseAngle(ca), 'closing angle');
    if (kind === 'connecting' && ca && String(t.closeDir ?? '').trim()) azObs(n, n - 1, parseDirection(t.closeDir) - parseAngle(ca), 'closing angle');
  } else {
    rows.forEach((r, i) => azObs(from(i), to(i), parseDirection(r.dir)));
  }

  // Unknowns: N and E of each free station; one unknown for a station held to a line
  let u = 0;
  for (const s of st) {
    if (s.fixed) continue;
    s.col = u;
    u += s.line ? 1 : 2;
  }
  const dof = obs.length - u;
  if (dof < 1) throw new TraverseError('Not enough measurements for a least squares adjustment.');

  // d(N,E)/d(unknowns) for a station, as [[col, dN, dE], ...]
  const partials = (s) => (s.fixed ? [] : s.line ? [[s.col, s.line.dn, s.line.de]] : [[s.col, 1, 0], [s.col + 1, 0, 1]]);
  const place = (s) => { if (s.line) { s.n = s.line.n0 + s.s * s.line.dn; s.e = s.line.e0 + s.s * s.line.de; } };

  function azimuth(a, b) {
    const dN = b.n - a.n, dE = b.e - a.e, d2 = dN * dN + dE * dE;
    // d(az)/dN_b = -dE/d2, d(az)/dE_b = dN/d2; the from-point gets the opposite sign
    return { az: Math.atan2(dE, dN), gN: -dE / d2, gE: dN / d2 };
  }
  // Computed value and gradient of one observation: { f, g: Map(col -> derivative) }
  function evaluate(o) {
    const g = new Map();
    const add = (s, dN, dE) => { for (const [c, pn, pe] of partials(s)) g.set(c, (g.get(c) || 0) + dN * pn + dE * pe); };
    if (o.type === 'dist') {
      const a = st[o.i], b = st[o.j];
      const dN = b.n - a.n, dE = b.e - a.e, d = Math.hypot(dN, dE);
      add(b, dN / d, dE / d); add(a, -dN / d, -dE / d);
      return { f: d, g };
    }
    if (o.type === 'az') {
      const a = st[o.i], b = st[o.j], r = azimuth(a, b);
      add(b, r.gN, r.gE); add(a, -r.gN, -r.gE);
      return { f: r.az, g };
    }
    const at = st[o.at], f = azimuth(at, st[o.f]), b = azimuth(at, st[o.b]);
    add(st[o.f], f.gN, f.gE); add(at, -f.gN, -f.gE);
    add(st[o.b], -b.gN, -b.gE); add(at, b.gN, b.gE);
    return { f: f.az - b.az, g };
  }
  const misclose = (o, f) => (o.type === 'dist' ? o.value - f : wrapPi(o.value - f));

  let N, iterations = 0;
  for (; iterations < 25; iterations++) {
    N = Array.from({ length: u }, () => new Float64Array(u));
    const rhs = new Float64Array(u);
    for (const o of obs) {
      const { f, g } = evaluate(o);
      const w = 1 / (o.sigma * o.sigma), l = misclose(o, f);
      for (const [c1, a1] of g) {
        rhs[c1] += a1 * w * l;
        for (const [c2, a2] of g) N[c1][c2] += a1 * w * a2;
      }
    }
    const dx = solve(N, rhs);
    let biggest = 0;
    for (const s of st) {
      if (s.fixed) continue;
      if (s.line) { s.s += dx[s.col]; place(s); biggest = Math.max(biggest, Math.abs(dx[s.col])); }
      else { s.n += dx[s.col]; s.e += dx[s.col + 1]; biggest = Math.max(biggest, Math.abs(dx[s.col]), Math.abs(dx[s.col + 1])); }
    }
    if (biggest < 1e-10) { iterations++; break; }
  }

  // Residuals (adjusted minus measured) and the statistics
  let vtpv = 0;
  const residuals = obs.map((o) => {
    const { f } = evaluate(o);
    const v = -misclose(o, f);
    vtpv += (v / o.sigma) ** 2;
    return { o, v, adjusted: f };
  });
  const sigma0 = Math.sqrt(vtpv / dof);
  const Q = invert(N);
  const z = 1.959964;
  const chi = (zz) => dof * (1 - 2 / (9 * dof) + zz * Math.sqrt(2 / (9 * dof))) ** 3; // Wilson-Hilferty
  const chiLow = Math.max(0, chi(-z)), chiHigh = chi(z);

  const sd = (s) => {
    if (s.fixed) return { sN: 0, sE: 0 };
    if (s.line) { const q = Q[s.col][s.col]; return { sN: sigma0 * Math.sqrt(q) * Math.abs(s.line.dn), sE: sigma0 * Math.sqrt(q) * Math.abs(s.line.de) }; }
    return { sN: sigma0 * Math.sqrt(Q[s.col][s.col]), sE: sigma0 * Math.sqrt(Q[s.col + 1][s.col + 1]) };
  };
  const points = st.map((s) => ({ name: s.name, n: s.n, e: s.e, fixed: !!s.fixed, ...sd(s) }));
  const courses = rows.map((_, i) => {
    const a = st[from(i)], b = st[to(i)];
    return { from: a.name, to: b.name, az: norm360(toDeg(Math.atan2(b.e - a.e, b.n - a.n))), dist: Math.hypot(b.n - a.n, b.e - a.e) };
  });
  const label = (o) => (o.type === 'angle' ? `${st[o.b].name}-${st[o.at].name}-${st[o.f].name}` : `${st[o.i].name}-${st[o.j].name}`);
  const observations = residuals.map(({ o, v, adjusted }) => {
    const k = o.neg ? -1 : 1;
    return {
      type: o.type,
      label: label(o),
      note: o.label || '',
      measured: o.type === 'dist' ? o.value : norm360(k * toDeg(o.value)),
      adjusted: o.type === 'dist' ? adjusted : norm360(k * toDeg(adjusted)),
      residual: o.type === 'dist' ? v : (k * v) / SEC,     // units, or seconds of arc
      sigma: o.type === 'dist' ? o.sigma : o.sigma / SEC,
      std: (k * v) / o.sigma,                              // standardized residual
    };
  });

  return {
    points, courses, observations,
    dof, sigma0, vtpv, chiLow, chiHigh, pass: vtpv >= chiLow && vtpv <= chiHigh,
    iterations, kind, method,
    area: kind === 'loop' ? polygonArea(points) : null,
    settings: { sigmaAngle: sA, sigmaDist: sC, ppm, units },
    heldBearing: method === 'interior',
  };
}

/** Solve the symmetric positive definite system N x = b (Cholesky). */
function solve(N, b) {
  const L = cholesky(N);
  const n = b.length, y = new Float64Array(n), x = new Float64Array(n);
  for (let i = 0; i < n; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= L[i][k] * y[k]; y[i] = s / L[i][i]; }
  for (let i = n - 1; i >= 0; i--) { let s = y[i]; for (let k = i + 1; k < n; k++) s -= L[k][i] * x[k]; x[i] = s / L[i][i]; }
  return x;
}

function cholesky(N) {
  const n = N.length, L = Array.from({ length: n }, () => new Float64Array(n));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = N[i][j];
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      if (i === j) {
        if (!(s > 0)) throw new TraverseError('The measurements do not fix every point, so least squares cannot solve this traverse. Check for repeated points or a missing distance.');
        L[i][i] = Math.sqrt(s);
      } else L[i][j] = s / L[j][j];
    }
  }
  return L;
}

function invert(N) {
  const n = N.length;
  return Array.from({ length: n }, (_, j) => { const e = new Float64Array(n); e[j] = 1; return solve(N, e); })
    .map((col, j, cols) => cols.map((c) => c[j])); // symmetric, so rows and columns agree
}
