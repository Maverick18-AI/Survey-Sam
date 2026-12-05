// Hand-worked checks from the December 2026 math audit. Every expected value
// here was worked out by hand (shown in the comments), not copied from the app.
// The large randomized cross-check lives in audit/verify.py.
import test from 'node:test';
import assert from 'node:assert/strict';
import { formatDMS, formatDirection, formatSeconds, toDDMMSS, parseDirection } from '../js/angles.js';
import { intersectDistDist } from '../js/cogo.js';
import { computeTraverse } from '../js/traverse.js';
import { computeLevel, allowable } from '../js/level.js';
import { parseMeasure, feetInches, computeStructure, pipeRuns } from '../js/sewer.js';
import { fixed, signed } from '../js/num.js';

const close = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b}, got ${a}`);

test('angle display never shows -0 or 360', () => {
  // -0.00036" rounds to zero seconds, so there is nothing negative left to show
  assert.equal(formatDMS(-1e-7), '0°00\'00"');
  assert.equal(toDDMMSS(-1e-7), '0.0000');
  // 359°59'59.964" rounds to 360°00'00", which as an azimuth is 0°00'00"
  assert.equal(formatDirection(359.99999, 'azimuth'), '0°00\'00"');
  // A misclosure of -0.04" shows as +0.0", and 59.96" carries to a full minute
  assert.equal(formatSeconds(-0.04 / 3600), '+0.0"');
  assert.equal(formatSeconds(59.96 / 3600), '+0°01\'00.0"');
  assert.equal(formatSeconds(-75 / 3600), '-0°01\'15.0"');
});

test('bearing quadrant boundaries', () => {
  // N 0 W and N 0 E are both due north; S 90 W is due west
  assert.equal(parseDirection('N 0 W'), 0);
  assert.equal(parseDirection('S 90 W'), 270);
  assert.equal(parseDirection('S 0 E'), 180);
  assert.ok(Number.isNaN(parseDirection('N 90.0001 E')));
  assert.equal(formatDirection(270, 'bearing'), 'S 90°00\'00" W');
});

test('distance-distance: right is clockwise from A to B', () => {
  // A (0,0), B north at 80. Circles of 50 and 50 meet at N 40, E +/-30.
  // Facing north from A, right is east.
  const [r, l] = intersectDistDist({ n: 0, e: 0 }, 50, { n: 80, e: 0 }, 50);
  assert.equal(r.side, 'right'); close(r.n, 40, 1e-9); close(r.e, 30, 1e-9);
  assert.equal(l.side, 'left'); close(l.e, -30, 1e-9);
});

test('square traverse worked by hand', () => {
  // 100 ft square run clockwise from 1000,1000, first course due north.
  // Interior angles each read 90°00'10": sum 360°00'40", misclosure +40", -10" each.
  // Balanced azimuths 0, 90, 180, 270. Distances 100.02, 100.00, 99.98, 100.00.
  // Sum lat = 100.02 - 99.98 = +0.04, sum dep = 0. Linear 0.04 over 400.00 -> 1:10,000.
  // Compass corrections to latitude: -0.04 * L / 400:
  //   -0.010002, -0.010000, -0.009998, -0.010000
  // Points: 2 = (1100.009998, 1000), 3 = (1099.999998, 1100), 4 = (1000.010000, 1100)
  // Area: trapezoid with sides 100.009998 and 99.989998, width 100 -> 9,999.9998 sq ft
  const r = computeTraverse({
    kind: 'loop', method: 'interior', turn: 'cw', startN: 1000, startE: 1000, firstDir: 'N 0 E',
    rows: [
      { angle: '90 00 10', dist: '100.02', to: '2' },
      { angle: '90 00 10', dist: '100.00', to: '3' },
      { angle: '90 00 10', dist: '99.98', to: '4' },
      { angle: '90 00 10', dist: '100.00', to: '1' },
    ],
  });
  close(r.angular.misclosure * 3600, 40, 1e-6, 'angular misclosure');
  close(r.angular.perAngle * 3600, -10, 1e-6, 'per angle');
  [0, 90, 180, 270].forEach((az, i) => close(r.courses[i].az, az, 1e-9, `az ${i + 1}`));
  close(r.errN, 0.04, 1e-9); close(r.errE, 0, 1e-9);
  close(r.precision, 10000, 1e-6);
  close(r.courses[0].corrLat, -0.010002, 1e-9);
  close(r.courses[2].corrLat, -0.009998, 1e-9);
  close(r.points[1].n, 1100.009998, 1e-9); close(r.points[1].e, 1000, 1e-9);
  close(r.points[2].n, 1099.999998, 1e-9); close(r.points[2].e, 1100, 1e-9);
  close(r.points[3].n, 1000.01, 1e-9); close(r.points[3].e, 1100, 1e-9);
  close(r.area, 9999.9998, 1e-6);
  assert.deepEqual(r.warnings, []);
});

test('wrong travel direction gives a mirror image that still closes', () => {
  // Why the app cannot warn about this: flipping clockwise/counterclockwise reflects
  // every azimuth about the first course, and a reflected closed figure is still closed.
  // The sketch is the check. Here a 3-4-5 triangle (angles 53°07'48.4", 90°, 36°52'11.6") is entered both ways.
  const rows = [['53 07 48.4', '300'], ['90', '400'], ['36 52 11.6', '500']].map(([angle, dist]) => ({ angle, dist }));
  const cw = computeTraverse({ kind: 'loop', method: 'interior', turn: 'cw', startN: 0, startE: 0, firstDir: '0', rows });
  const ccw = computeTraverse({ kind: 'loop', method: 'interior', turn: 'ccw', startN: 0, startE: 0, firstDir: '0', rows });
  close(cw.points[2].e, 400, 1e-3); close(ccw.points[2].e, -400, 1e-3);
  close(cw.area, 60000, 0.5); close(ccw.area, 60000, 0.5);
  assert.ok(cw.linear < 0.01 && ccw.linear < 0.01);
});

test('traverse warns about exterior angles', () => {
  // Exterior angles of a square are 270° each: sum 1080° vs 360°, 720° too much
  const r = computeTraverse({
    kind: 'loop', method: 'interior', turn: 'cw', startN: 0, startE: 0, firstDir: '0',
    rows: [['270', '100'], ['270', '100'], ['270', '100'], ['270', '100']].map(([angle, dist]) => ({ angle, dist })),
  });
  assert.ok(r.warnings.some((w) => /exterior/.test(w)), r.warnings.join());
});

test('level run worked by hand', () => {
  // BM1 100.000 + BS 5.123 = HI 105.123; - FS 3.456 = TP1 101.667
  // TP1 + BS 4.000 = HI 105.667; - FS 2.111 = BM2 103.556. Known 103.550, misclosure +0.006.
  // Side shot from the second setup: 105.667 - 1.234 = 104.433.
  // Two setups: TP1 gets -0.003, BM2 -0.006, the side shot takes TP1's -0.003.
  const r = computeLevel({
    startElev: '100.000', endElev: '103.550', units: 'm', order: 'third', length: '1000',
    rows: [
      { sta: 'BM1', bs: '5.123' },
      { sta: 'TP1', fs: '3.456', bs: '4.000' },
      { sta: 'SS', is: '1.234' },
      { sta: 'BM2', fs: '2.111' },
    ],
  });
  const e = r.rows.map((x) => x.elev), a = r.rows.map((x) => x.adjElev);
  close(e[1], 101.667, 1e-9); close(e[2], 104.433, 1e-9); close(e[3], 103.556, 1e-9);
  close(r.misclosure, 0.006, 1e-9);
  close(a[1], 101.664, 1e-9); close(a[2], 104.430, 1e-9); close(a[3], 103.550, 1e-9);
  close(r.arithmetic.sumBS - r.arithmetic.sumFS, 3.556, 1e-9);
  // Third order over 1 km: 12 mm. 0.006 m is within it.
  close(r.allowable, 0.012, 1e-12); assert.equal(r.pass, true);
});

test('allowable misclosure uses the FGCS 1984 loop limits', () => {
  // 4 mm, 5 mm, 6 mm, 8 mm, 12 mm times the square root of the km run
  close(allowable('first1', 1000, 'm'), 0.004, 1e-15);
  close(allowable('first2', 4000, 'm'), 0.010, 1e-15); // 5 mm x 2
  close(allowable('second1', 1000, 'm'), 0.006, 1e-15);
  close(allowable('second2', 1000, 'm'), 0.008, 1e-15);
  close(allowable('third', 1000, 'm'), 0.012, 1e-15);
  // 1 km in feet is 3280.8399 ft; 12 mm is 0.03937 ft
  close(allowable('third', 1000 / 0.3048, 'ft'), 0.012 / 0.3048, 1e-12);
  // Custom 0.05 ft x sqrt(miles) over one mile
  close(allowable('ft', 5280, 'ft', 0.05), 0.05, 1e-15);
});

test('measure downs: every way a crew writes feet and inches', () => {
  const want = (ft, inch) => ft + inch / 12;
  close(parseMeasure('6.42'), 6.42, 1e-12);
  close(parseMeasure("6.42'"), 6.42, 1e-12);
  close(parseMeasure('6.42 ft'), 6.42, 1e-12);
  close(parseMeasure('6\'5"'), want(6, 5), 1e-12);
  close(parseMeasure('6\' 5 1/2"'), want(6, 5.5), 1e-12);
  close(parseMeasure('6-5-1/2'), want(6, 5.5), 1e-12);
  close(parseMeasure('6 11 7/8'), want(6, 11.875), 1e-12);
  close(parseMeasure("6' 11/16\""), want(6, 11 / 16), 1e-12);
  close(parseMeasure('6′ 5″'), want(6, 5), 1e-12);
  // Inches alone: 5" is five inches, not five feet
  close(parseMeasure('5"'), 5 / 12, 1e-12);
  close(parseMeasure('5 1/2"'), 5.5 / 12, 1e-12);
  // Refused: negative, 12 inches or more, and the ambiguous "6 1/2"
  for (const s of ['-1', '-6-5', '6 12', '12"', '6 1/2', '6-1/2', '6 5/0']) assert.ok(Number.isNaN(parseMeasure(s)), s);
  // Metres: decimals only
  close(parseMeasure('2.345', 'm'), 2.345, 1e-12);
  assert.ok(Number.isNaN(parseMeasure('6\'5"', 'm')));
});

test('feet and inches display to the nearest eighth', () => {
  // 6.427 ft = 77.124 in = 6' 5.124" -> 5 1/8 (0.124 is nearest 1/8)
  assert.equal(feetInches(6.427), '6\' 5-1/8"');
  // 6.99999 ft = 83.99988 in -> rounds to 84 in = 7' 0"
  assert.equal(feetInches(6.99999), '7\' 0"');
  assert.equal(feetInches(6.0104), '6\' 0-1/8"');
});

test('manhole worked by hand', () => {
  // Rim 101.25. Pipes measure 7.30 and 7' 6" (7.5). Sump 8.00.
  // Inverts 93.95 and 93.75. Depth 8.00 to the sump. Low invert 93.75.
  const a = computeStructure({ name: 'MH1', rim: '101.25', sump: '8.00', pipes: [{ md: '7.30', to: 'MH2', length: '200' }, { md: '7\' 6"' }] }, 'ft');
  close(a.pipes[0].invert, 93.95, 1e-9); close(a.pipes[1].invert, 93.75, 1e-9);
  close(a.depth, 8, 1e-12); close(a.lowInvert, 93.75, 1e-9);
  // MH2 rim 100.00, measure down 7.05 -> invert 92.95. Fall 1.00 over 200 -> 0.50%, MH1 to MH2.
  const b = computeStructure({ name: 'MH2', rim: '100.00', pipes: [{ md: '7.05', to: 'mh1' }] }, 'ft');
  const [run] = pipeRuns([a, b]);
  assert.equal(run.from, 'MH1'); assert.equal(run.to, 'MH2');
  close(run.fall, 1, 1e-9); close(run.slope, 0.005, 1e-12);
  // Rim typed with a thousands comma
  close(computeStructure({ name: 'X', rim: '1,001.25', pipes: [{ md: '1.25' }] }).pipes[0].invert, 1000, 1e-9);
});

test('display rounding is half away from zero on the typed decimal', () => {
  // toFixed would give 2.67 and 1.00 here because of binary storage
  assert.equal(fixed(2.675, 2), '2.68');
  assert.equal(fixed(1.005, 2), '1.01');
  assert.equal(fixed(100.5555, 3), '100.556');
  assert.equal(fixed(-0.0025, 3), '-0.003');
  assert.equal(fixed(-0.0004, 3), '0.000');
  assert.equal(signed(-0.0004, 3), '+0.000');
  assert.equal(signed(0.0125, 3), '+0.013');
  assert.equal(fixed(NaN), '—');
});
