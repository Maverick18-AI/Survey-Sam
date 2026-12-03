// Run with: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseAngle, parseBearing, parseDirection, formatDMS, formatBearing, toDDMMSS, norm180,
} from '../js/angles.js';
import {
  inverse, forward, intersectDirDir, intersectDistDist, intersectDirDist, polygonArea, angleRight,
} from '../js/cogo.js';
import { computeTraverse, pointsToCSV, parsePNEZD } from '../js/traverse.js';

const close = (a, b, tol = 1e-6, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a}`);
const sec = 1 / 3600;

test('parseAngle handles every typed form', () => {
  const want = 45 + 30 / 60 + 15 / 3600;
  for (const s of ['45.3015', '45 30 15', '45-30-15', '45°30\'15"', '45d30m15s', '45:30:15']) close(parseAngle(s), want, 1e-12, s);
  close(parseAngle('45.30155'), 45 + 30 / 60 + 15.5 / 3600, 1e-12);
  close(parseAngle('45.5d'), 45.5, 1e-12);
  close(parseAngle('45'), 45, 1e-12);
  close(parseAngle('45.3'), 45.5, 1e-12); // 45°30'
  close(parseAngle('-12.0030'), -(12 + 30 / 3600), 1e-12);
  assert.ok(Number.isNaN(parseAngle('45.6015')), 'minutes over 59 rejected');
  assert.ok(Number.isNaN(parseAngle('45 30 75')), 'seconds over 59 rejected');
  assert.ok(Number.isNaN(parseAngle('abc')));
  assert.ok(Number.isNaN(parseAngle('')));
});

test('bearings convert to azimuths in all four quadrants', () => {
  close(parseBearing('N45.3015E'), 45.50416666, 1e-6);
  close(parseBearing('S 30 00 00 E'), 150, 1e-12);
  close(parseBearing('S 30 00 00 W'), 210, 1e-12);
  close(parseBearing('N 30°00\'00" W'), 330, 1e-12);
  close(parseBearing('N 0 E'), 0, 1e-12);
  assert.ok(Number.isNaN(parseBearing('N 95 E')));
  close(parseDirection('210.1530'), 210.258333333, 1e-6);
  close(parseDirection('s30w'), 210, 1e-12);
});

test('formatting rounds and carries seconds correctly', () => {
  assert.equal(formatDMS(45.504166666), '45°30\'15"');
  assert.equal(formatDMS(29.99999), '30°00\'00"'); // 59.96" rounds up and carries
  assert.equal(formatBearing(210), 'S 30°00\'00" W');
  assert.equal(formatBearing(359.99999), 'N 0°00\'00" E');
  assert.equal(formatBearing(135.25), 'S 44°45\'00" E');
  assert.equal(toDDMMSS(45.504166666), '45.3015');
  close(norm180(350), -10, 1e-12);
});

test('inverse and forward are consistent', () => {
  const a = { n: 1000, e: 1000 };
  const b = { n: 1300, e: 1400 };
  const inv = inverse(a, b);
  close(inv.dist, 500, 1e-9);
  close(inv.az, Math.atan2(400, 300) * 180 / Math.PI, 1e-12); // 53°07'48.37"
  const f = forward(a, inv.az, inv.dist);
  close(f.n, b.n, 1e-9); close(f.e, b.e, 1e-9);
  close(inverse(b, a).az, inv.az + 180, 1e-9);
});

test('intersections', () => {
  const p = intersectDirDir({ n: 0, e: 0 }, 45, { n: 0, e: 100 }, 315);
  close(p.n, 50, 1e-9); close(p.e, 50, 1e-9);
  assert.equal(intersectDirDir({ n: 0, e: 0 }, 0, { n: 0, e: 10 }, 180), null);

  const dd = intersectDistDist({ n: 0, e: 0 }, 50, { n: 0, e: 80 }, 50);
  assert.equal(dd.length, 2);
  for (const q of dd) { close(q.e, 40, 1e-9); close(Math.abs(q.n), 30, 1e-9); }
  assert.equal(intersectDistDist({ n: 0, e: 0 }, 10, { n: 0, e: 100 }, 10).length, 0);

  const dl = intersectDirDist({ n: 0, e: 0 }, 90, { n: 0, e: 100 }, 30);
  assert.equal(dl.length, 2);
  close(dl[0].e, 70, 1e-9); close(dl[1].e, 130, 1e-9);
});

test('area of a 300 x 200 rectangle', () => {
  close(polygonArea([{ n: 0, e: 0 }, { n: 200, e: 0 }, { n: 200, e: 300 }, { n: 0, e: 300 }]), 60000, 1e-9);
});

// A real-looking five-sided parcel, traversed clockwise.
const P = [
  { name: '1', n: 5000.000, e: 5000.000 },
  { name: '2', n: 5412.337, e: 5089.512 },
  { name: '3', n: 5397.904, e: 5520.668 },
  { name: '4', n: 5103.226, e: 5655.090 },
  { name: '5', n: 4870.551, e: 5301.770 },
];
const N = P.length;
const prev = (i) => P[(i - 1 + N) % N];
const next = (i) => P[(i + 1) % N];
const exact = P.map((p, i) => ({
  dist: inverse(p, next(i)).dist,
  az: inverse(p, next(i)).az,
  // Clockwise traverse: interior angle = angle turned clockwise from foresight to backsight
  interior: angleRight(next(i), p, prev(i)),
  right: angleRight(prev(i), p, next(i)),
}));
const fmt = (deg) => toDDMMSS(deg, 2);

test('perfect loop with interior angles closes with zero error', () => {
  const r = computeTraverse({
    kind: 'loop', method: 'interior', turn: 'cw', startName: '1', startN: 5000, startE: 5000,
    firstDir: formatBearing(exact[0].az, 3),
    rows: P.map((p, i) => ({ to: next(i).name, angle: fmt(exact[i].interior), dist: exact[i].dist.toFixed(6) })),
  });
  close(r.angular.measuredSum, 540, 0.02 * sec);
  close(r.linear, 0, 1e-4);
  r.points.forEach((pt, i) => { close(pt.n, P[i].n, 1e-4); close(pt.e, P[i].e, 1e-4); });
  close(r.area, polygonArea(P), 1e-2);
});

test('loop with blunders: angles balance and compass rule closes exactly', () => {
  const angleErr = [5, -3, 8, 2, 4]; // seconds; total +16"
  const distErr = [0.03, -0.02, 0.04, 0.01, -0.01];
  const r = computeTraverse({
    kind: 'loop', method: 'interior', turn: 'cw', startName: '1', startN: 5000, startE: 5000,
    firstDir: formatBearing(exact[0].az, 3),
    rows: P.map((p, i) => ({
      to: next(i).name,
      angle: fmt(exact[i].interior + angleErr[i] * sec),
      dist: (exact[i].dist + distErr[i]).toFixed(4),
    })),
  });
  close(r.angular.misclosure * 3600, 16, 0.1);
  close(r.angular.perAngle * 3600, -3.2, 0.02);
  // Balanced angles sum to exactly (n-2)*180
  close(r.courses.reduce((s, c) => s + c.angle, 0), 540, 1e-9);
  // Corrections remove the error entirely
  close(r.courses.reduce((s, c) => s + c.adjLat, 0), 0, 1e-9);
  close(r.courses.reduce((s, c) => s + c.adjDep, 0), 0, 1e-9);
  close(r.courses.reduce((s, c) => s + c.corrLat, 0), -r.errN, 1e-9);
  // Compass rule: correction proportional to course length
  const k0 = r.courses[0].corrLat / r.courses[0].dist;
  r.courses.forEach((c) => close(c.corrLat / c.dist, k0, 1e-12));
  // Last computed point is the start point again
  close(r.courses.at(-1).n, 5000, 1e-9); close(r.courses.at(-1).e, 5000, 1e-9);
  assert.ok(r.precision > 5000 && r.precision < 200000, `precision 1:${r.precision}`);
  assert.equal(r.points.length, 5);
});

test('counterclockwise loop gives the same figure', () => {
  const rev = [...P].reverse(); // 5,4,3,2,1 counterclockwise
  const order = [P[0], ...P.slice(1).reverse()]; // 1,5,4,3,2
  const M = order.length;
  const rows = order.map((p, i) => {
    const nx = order[(i + 1) % M], pv = order[(i - 1 + M) % M];
    return { to: nx.name, angle: fmt(angleRight(pv, p, nx)), dist: inverse(p, nx).dist.toFixed(6) };
  });
  const r = computeTraverse({
    kind: 'loop', method: 'interior', turn: 'ccw', startName: '1', startN: 5000, startE: 5000,
    firstDir: toDDMMSS(inverse(order[0], order[1]).az, 3), rows,
  });
  assert.ok(rev.length === 5);
  close(r.linear, 0, 1e-4);
  close(r.angular.measuredSum, 540, 0.02 * sec);
  close(r.area, polygonArea(P), 1e-2);
});

test('connecting traverse with angles right and closing azimuth', () => {
  // Run 1 -> 2 -> 3 -> 4, backsight on 5, foresight from 4 toward 5.
  const legs = [0, 1, 2];
  const bsAz = inverse(P[0], P[4]).az;
  const closeAz = inverse(P[3], P[4]).az;
  const angErr = [3, 3, 3]; const closeErr = 3; // a steady +3" per angle, total +12", which balancing removes exactly
  const rows = legs.map((i) => ({ to: P[i + 1].name, angle: fmt(angleRight(i === 0 ? P[4] : P[i - 1], P[i], P[i + 1]) + angErr[i] * sec), dist: exact[i].dist.toFixed(4) }));
  const closeAngle = angleRight(P[2], P[3], P[4]) + closeErr * sec;
  const r = computeTraverse({
    kind: 'connecting', method: 'anglesRight', startName: '1', startN: P[0].n, startE: P[0].e,
    endN: P[3].n, endE: P[3].e, bsDir: toDDMMSS(bsAz, 3), closeDir: toDDMMSS(closeAz, 3), closeAngle: fmt(closeAngle), rows,
  });
  close(r.angular.misclosure * 3600, 12, 0.1);
  close(r.angular.perAngle * 3600, -3, 0.05);
  // Adjusted azimuths match the true ones
  legs.forEach((i) => close(r.courses[i].az, exact[i].az, 0.1 * sec));
  // Distances were rounded to 0.0001 so the linear error is tiny, and the adjusted end is exact
  assert.ok(r.linear < 0.001);
  close(r.courses.at(-1).n, P[3].n, 1e-9); close(r.courses.at(-1).e, P[3].e, 1e-9);
  assert.equal(r.points.at(-1).name, '4');
});

test('directions-only connecting traverse with error in distances', () => {
  const r = computeTraverse({
    kind: 'connecting', method: 'directions', startName: 'A', startN: 1000, startE: 1000, endN: 1000, endE: 1300,
    rows: [
      { to: 'B', dir: 'N 90 00 00 E', dist: '100.02' },
      { to: 'C', dir: '90', dist: '100.02' },
      { to: 'D', dir: 'S89.5959E', dist: '99.99' },
    ],
  });
  close(r.errE, 0.03, 1e-3);
  close(r.courses.at(-1).e, 1300, 1e-9);
  close(r.courses.at(-1).n, 1000, 1e-9);
  assert.equal(r.area, null);
});

test('helpful errors for missing input', () => {
  assert.throws(() => computeTraverse({ kind: 'loop', method: 'interior', startN: '', startE: 1, rows: [] }), /start point/);
  assert.throws(() => computeTraverse({ kind: 'loop', method: 'directions', startN: 0, startE: 0, rows: [{ dir: 'N', dist: '1' }, { dir: '1', dist: '1' }, { dir: '2', dist: 'x' }] }), /Course 1|Course 3/);
});

test('PNEZD CSV round trip', () => {
  const csv = pointsToCSV([{ name: '101', n: 5000, e: 5000, z: 100.5, desc: 'IP, found' }, { name: '102', n: 5100.12345, e: 4999.5, desc: 'MAG' }]);
  assert.equal(csv.split('\n')[0], '101,5000.0000,5000.0000,100.5000,"IP, found"');
  const back = parsePNEZD('P,N,E,Z,D\n' + csv);
  assert.equal(back.points.length, 2);
  assert.equal(back.points[0].desc, 'IP, found');
  close(back.points[1].n, 5100.1235, 1e-9);
});
