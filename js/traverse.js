// Traverse reduction and compass rule (Bowditch) adjustment.
//
// A traverse is a list of courses. Course i runs from the previous station to
// `to`. Each course can carry:
//   angle - the angle measured at its FROM station (the occupied station)
//   dir   - a bearing or azimuth for the course
//   dist  - horizontal distance
//
// Methods:
//   'interior'    Closed loop with measured interior angles. Course 1 needs a
//                 known direction. The angle on course 1 is the angle at the
//                 start station and is used only for the angular check.
//   'anglesRight' Angles turned clockwise from the backsight to the foresight.
//                 Needs the azimuth from the start station to a backsight.
//                 For a connecting traverse, an optional closing angle at the
//                 end station to a known foresight azimuth gives an angular check.
//   'directions'  Each course has its own bearing or azimuth. No angular check.
//
// Kind:
//   'loop'        Ends back on the start point.
//   'connecting'  Ends on a different known point.

import { parseAngle, parseDirection, norm360, norm180 } from './angles.js';
import { latDep, inverse, polygonArea } from './cogo.js';
import { fixed } from './num.js';

export class TraverseError extends Error {}

function num(v) {
  if (typeof v === 'number') return v;
  if (v == null || String(v).trim() === '') return NaN;
  return Number(String(v).replace(/,/g, ''));
}

/**
 * Reduce and adjust a traverse.
 * @param {object} t   traverse record (strings allowed for typed values)
 * @returns {object}   results, see bottom of function
 */
export function computeTraverse(t) {
  const kind = t.kind === 'connecting' ? 'connecting' : 'loop';
  const method = t.method || 'interior';
  const start = { n: num(t.startN), e: num(t.startE) };
  if (!Number.isFinite(start.n) || !Number.isFinite(start.e)) throw new TraverseError('Enter the start point northing and easting.');

  const rows = (t.rows || []).filter((r) => r && (String(r.dist ?? '').trim() !== '' || String(r.angle ?? '').trim() !== '' || String(r.dir ?? '').trim() !== ''));
  if (rows.length < (kind === 'loop' ? 3 : 1)) throw new TraverseError(kind === 'loop' ? 'A loop traverse needs at least 3 courses.' : 'Enter at least one course.');

  const n = rows.length;
  const dists = rows.map((r, i) => {
    const d = num(r.dist);
    if (!Number.isFinite(d) || d <= 0) throw new TraverseError(`Course ${i + 1}: enter a distance greater than zero.`);
    return d;
  });

  let azimuths = [];          // adjusted azimuth of each course
  let angular = null;         // angular check results, when there is one
  let usedAngles = null;      // balanced angles, when angles were used

  if (method === 'interior') {
    if (kind !== 'loop') throw new TraverseError('Interior angles only apply to a closed loop. Use angles right for a connecting traverse.');
    const firstAz = parseDirection(t.firstDir);
    if (!Number.isFinite(firstAz)) throw new TraverseError('Enter the bearing or azimuth of the first course.');
    const angles = rows.map((r, i) => {
      const a = parseAngle(r.angle);
      if (!Number.isFinite(a) || a <= 0 || a >= 360) throw new TraverseError(`Course ${i + 1}: enter the interior angle at its starting station.`);
      return a;
    });
    const sum = angles.reduce((s, a) => s + a, 0);
    const expected = (n - 2) * 180;
    const mis = sum - expected;
    const corr = t.balanceAngles === false ? 0 : -mis / n;
    usedAngles = angles.map((a) => a + corr);
    angular = { measuredSum: sum, expectedSum: expected, misclosure: mis, perAngle: corr, count: n };
    // Clockwise around the figure, interior angles are angles left.
    // Counterclockwise, they are angles right.
    const sign = t.turn === 'ccw' ? 1 : -1;
    azimuths[0] = norm360(firstAz);
    for (let i = 1; i < n; i++) azimuths[i] = norm360(azimuths[i - 1] + 180 + sign * usedAngles[i]);
    // Closing check against the first course through the angle at the start station.
    const back = norm360(azimuths[n - 1] + 180 + sign * usedAngles[0]);
    angular.closesTo = back;
  } else if (method === 'anglesRight') {
    const bsAz = parseDirection(t.bsDir);
    if (!Number.isFinite(bsAz)) throw new TraverseError('Enter the bearing or azimuth from the start point to the backsight.');
    const angles = rows.map((r, i) => {
      const a = parseAngle(r.angle);
      if (!Number.isFinite(a) || a < 0 || a >= 360) throw new TraverseError(`Course ${i + 1}: enter the angle right at its starting station.`);
      return a;
    });
    const raw = [];
    raw[0] = norm360(bsAz + angles[0]);
    for (let i = 1; i < n; i++) raw[i] = norm360(raw[i - 1] + 180 + angles[i]);
    usedAngles = angles.slice();
    azimuths = raw.slice();

    const closeAngleText = String(t.closeAngle ?? '').trim();
    const closeDirText = String(t.closeDir ?? '').trim();
    let closeAngle = NaN, knownClose = NaN;
    if (kind === 'loop') {
      // Back on the start point: the closing angle turns from the last station to the original backsight.
      knownClose = bsAz;
      closeAngle = closeAngleText ? parseAngle(closeAngleText) : NaN;
    } else if (closeAngleText && closeDirText) {
      closeAngle = parseAngle(closeAngleText);
      knownClose = parseDirection(closeDirText);
    }
    if (Number.isFinite(closeAngle) && Number.isFinite(knownClose)) {
      const computed = norm360(raw[n - 1] + 180 + closeAngle);
      const mis = norm180(computed - knownClose);
      const m = n + 1; // every measured angle including the closing one
      const corr = t.balanceAngles === false ? 0 : -mis / m;
      angular = { misclosure: mis, perAngle: corr, count: m, computedClose: computed, knownClose };
      // Correcting each angle by corr shifts course k by (k + 1) * corr
      azimuths = raw.map((az, k) => norm360(az + (k + 1) * corr));
      usedAngles = angles.map((a) => a + corr);
      angular.closingAngleAdjusted = closeAngle + corr;
    }
  } else if (method === 'directions') {
    azimuths = rows.map((r, i) => {
      const az = parseDirection(r.dir);
      if (!Number.isFinite(az)) throw new TraverseError(`Course ${i + 1}: enter a bearing (like N45.3015E) or an azimuth.`);
      return az;
    });
  } else {
    throw new TraverseError('Unknown traverse method.');
  }

  // Latitudes and departures
  const courses = rows.map((r, i) => ({ ...latDep(azimuths[i], dists[i]), az: azimuths[i], dist: dists[i] }));
  const sumLat = courses.reduce((s, c) => s + c.lat, 0);
  const sumDep = courses.reduce((s, c) => s + c.dep, 0);
  const perimeter = dists.reduce((s, d) => s + d, 0);

  let end;
  if (kind === 'loop') end = start;
  else {
    end = { n: num(t.endN), e: num(t.endE) };
    if (!Number.isFinite(end.n) || !Number.isFinite(end.e)) throw new TraverseError('Enter the closing point northing and easting.');
  }

  const errN = start.n + sumLat - end.n;
  const errE = start.e + sumDep - end.e;
  const linear = Math.hypot(errN, errE);
  const precision = linear > 0 ? perimeter / linear : Infinity;
  const errorDir = linear > 0 ? inverse({ n: 0, e: 0 }, { n: errN, e: errE }).az : NaN;

  const adjust = t.adjust !== 'none';
  const names = [t.startName || '1'];
  rows.forEach((r, i) => {
    const last = i === n - 1;
    names.push(last && kind === 'loop' ? names[0] : (r.to || String(i + 2)));
  });

  let cur = { ...start };
  const out = courses.map((c, i) => {
    const cLat = adjust ? -errN * (c.dist / perimeter) : 0;
    const cDep = adjust ? -errE * (c.dist / perimeter) : 0;
    const aLat = c.lat + cLat;
    const aDep = c.dep + cDep;
    const from = { ...cur };
    cur = { n: cur.n + aLat, e: cur.e + aDep };
    const adj = inverse(from, cur);
    return {
      from: names[i], to: names[i + 1],
      az: c.az, dist: c.dist, lat: c.lat, dep: c.dep,
      corrLat: cLat, corrDep: cDep, adjLat: aLat, adjDep: aDep,
      adjAz: adj.az, adjDist: adj.dist,
      angle: usedAngles ? usedAngles[i] : null,
      n: cur.n, e: cur.e,
    };
  });

  const points = [{ name: names[0], n: start.n, e: start.e }];
  out.forEach((c, i) => {
    if (kind === 'loop' && i === n - 1) return; // back on the start point
    points.push({ name: c.to, n: c.n, e: c.e });
  });

  const area = kind === 'loop' ? polygonArea(points) : null;

  // Plain-language warnings for inputs that compute but are almost certainly wrong
  const warnings = [];
  if (angular && Math.abs(angular.misclosure) > 1) {
    warnings.push(method === 'interior' && Math.abs(Math.abs(angular.misclosure) - 720) < 1
      ? 'The angles add up to 720° too much, which is what exterior angles do. Enter the angles inside the figure, or use Angles right.'
      : `The angular misclosure is more than 1°. Look for a typo in an angle${method === 'interior' ? '' : ' or the backsight direction'} before using these results.`);
  }

  return {
    kind, method, adjusted: adjust, warnings,
    courses: out, points,
    angular,
    sumLat, sumDep, perimeter,
    errN, errE, linear, precision, errorDir,
    area,
  };
}

/** Points to CSV in PNEZD order (point, northing, easting, elevation, description). */
export function pointsToCSV(points, decimals = 4) {
  const esc = (s) => {
    const v = String(s ?? '');
    return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  };
  return points
    .map((p) => [esc(p.name), fixed(p.n, decimals), fixed(p.e, decimals), p.z == null || p.z === '' ? '' : fixed(Number(p.z), decimals), esc(p.desc || '')].join(','))
    .join('\n');
}

/** Parse PNEZD CSV text. Skips a header row and blank lines. */
export function parsePNEZD(text) {
  const out = [];
  const errors = [];
  String(text || '').split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    const cells = splitCSVLine(line);
    const [p, nn, ee, z, ...d] = cells.map((c) => c.trim());
    const n = Number(nn), e = Number(ee);
    if (!Number.isFinite(n) || !Number.isFinite(e)) {
      if (i > 0 || /\d/.test(nn || '')) errors.push(`Line ${i + 1}: northing and easting must be numbers.`);
      return;
    }
    out.push({ name: p, n, e, z: z === '' || z == null ? '' : Number(z), desc: d.join(',') });
  });
  return { points: out, errors };
}

function splitCSVLine(line) {
  const cells = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { cells.push(cur); cur = ''; }
    else cur += ch;
  }
  cells.push(cur);
  return cells;
}
