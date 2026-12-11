// Grade staking: stations, offsets, design grade, cut/fill and lath marks.
// Expected values are worked by hand in the comments.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseStation, formatStation, parseOffset, designElevation, profileLegs, gradeHI, cutFillText, computeGradeSheet,
} from '../js/grade.js';
import { gradeReport } from '../js/reports.js';
import { reportPDF } from '../js/sheet.js';
import { exampleGradeSheet } from '../js/grade-view.js';

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `expected ${b}, got ${a}`);

test('stations read and write in 100 ft and 1000 m stations', () => {
  assert.equal(parseStation('1+25.50'), 125.5);
  assert.equal(parseStation('STA 12+00'), 1200);
  assert.equal(parseStation('125.5'), 125.5);
  assert.equal(parseStation('-0+50'), -50);
  assert.ok(Number.isNaN(parseStation('0+100')));      // 100 is a full station, so 0+100 is a typo in feet
  assert.ok(Number.isNaN(parseStation('PAD A')));
  assert.equal(parseStation('0+025.500', 'm'), 25.5);
  assert.equal(parseStation('1+250', 'm'), 1250);
  assert.equal(formatStation(125.5), '1+25.50');
  assert.equal(formatStation(5), '0+05.00');
  assert.equal(formatStation(99.996), '1+00.00');      // rounds before splitting, never 0+100.00
  assert.equal(formatStation(-50), '-0+50.00');
  assert.equal(formatStation(1234.5, 'm'), '1+234.500');
});

test('offsets: left, right and on line', () => {
  assert.deepEqual(parseOffset('10 L'), { dist: 10, side: 'L' });
  assert.deepEqual(parseOffset('RT 12.5'), { dist: 12.5, side: 'R' });
  assert.deepEqual(parseOffset("10' right"), { dist: 10, side: 'R' });
  assert.deepEqual(parseOffset('-6'), { dist: 6, side: 'L' });
  assert.deepEqual(parseOffset(''), { dist: 0, side: '' });
  assert.ok(Number.isNaN(parseOffset('ten').dist));
});

test('design elevation from an elevation and grade', () => {
  // 100.00 at 1+00 on +2%: at 2+50 it is 100 + 0.02 × 150 = 103.00
  close(designElevation({ mode: 'grade', elev: '100', sta: '1+00', grade: '2' }, 250).elev, 103);
  // Falling 1.5% ahead means rising going back: at 0+00 it is 100 + 0.015 × 100 = 101.50
  close(designElevation({ mode: 'grade', elev: '100', sta: '1+00', grade: '-1.5' }, 0).elev, 101.5);
  // Flat pad: no station needed
  close(designElevation({ mode: 'grade', elev: '512.75', grade: '' }, NaN).elev, 512.75);
  assert.match(designElevation({ mode: 'grade', elev: '100', grade: '2' }, 50).error, /station of the design/);
});

test('design elevation along profile points', () => {
  const d = { mode: 'profile', points: [{ sta: '3+00', elev: '103.50' }, { sta: '1+00', elev: '100.00' }, { sta: '4+00', elev: '102.25' }] };
  // Sorted by station: 1+00 100.00, 3+00 103.50 (+1.75%), 4+00 102.25 (−1.25%)
  const { legs } = profileLegs(d.points);
  close(legs[0].grade, 1.75); close(legs[1].grade, -1.25);
  close(designElevation(d, 150).elev, 100.875);       // 100 + 0.0175 × 50
  close(designElevation(d, 350).elev, 102.875);       // 103.5 − 0.0125 × 50
  close(designElevation(d, 300).elev, 103.5);
  assert.match(designElevation(d, 450).error, /off the profile \(1\+00\.00 to 4\+00\.00\)/);
});

test('cut and fill text and rounding', () => {
  assert.equal(cutFillText(-2.345), 'C 2.35');          // half away from zero
  assert.equal(cutFillText(0.48), 'F 0.48');
  assert.equal(cutFillText(0.004), 'ON GRADE');
  assert.equal(cutFillText(-0.04, 'ft', '1'), 'ON GRADE');
  assert.equal(cutFillText(-0.05, 'ft', '1'), 'C 0.1');
  assert.equal(cutFillText(1.2604, 'ft', 'ftin'), "F 1' 3-1/8\"");  // 0.2604 ft = 3.125 in
  assert.equal(cutFillText(-0.4, 'm'), 'C 0.400');
});

test('level sheet: HI, grade rod, cut/fill and the offset stake lath', () => {
  const g = {
    design: { mode: 'grade', elev: '100', sta: '0+00', grade: '2' }, shots: 'rod', bm: '98.50', bs: '5.25', from: 'hub',
    stakes: [
      { sta: '1+00', off: '10 L', to: 'CL', shot: '1.60' },
      { sta: '0+50', shot: '2.75' },
      { sta: 'PAD', design: '101.00', shot: '2.00' },
      { sta: 'PAD2', shot: '1' },
      {},
    ],
  };
  close(gradeHI(g), 103.75);
  const r = computeGradeSheet(g, 'ft');
  assert.equal(r.rows.length, 4);                       // the blank row is skipped
  const [a, b, c, e] = r.rows;
  // 1+00: design 102.00, ground 103.75 − 1.60 = 102.15, cut 0.15; grade rod 103.75 − 102 = 1.75
  close(a.design, 102); close(a.shotElev, 102.15); close(a.gradeRod, 1.75); close(a.cutFill, -0.15, 1e-12);
  assert.deepEqual(a.lath, ['STA 1+00.00', "O/S 10' LT", 'TO CL', 'C 0.15', 'FR TOH']);
  // Rod 2.75 equals the grade rod: on grade
  assert.equal(b.cfText, 'ON GRADE');
  // Typed design 101.00, ground 101.75: cut 0.75
  assert.equal(c.designFrom, 'typed'); assert.equal(c.cfText, 'C 0.75');
  assert.match(e.error, /Not a station/);
  assert.deepEqual({ ...r.summary }, { stakes: 3, cuts: 2, fills: 0, onGrade: 1, maxCut: 0.75, maxFill: NaN });
});

test('cut/fill equals rod reading minus grade rod', () => {
  for (let k = 0; k < 200; k++) {
    const hi = 100 + k * 0.137, rod = (k % 13) * 0.311, design = 95 + (k % 7) * 0.91;
    const r = computeGradeSheet({ design: { mode: 'grade', elev: String(design) }, shots: 'rod', hi: String(hi), stakes: [{ sta: 'X', shot: String(rod) }] });
    close(r.rows[0].cutFill, rod - r.rows[0].gradeRod, 1e-9);
  }
});

test('elevation shots and missing input messages', () => {
  const r = computeGradeSheet({ design: { mode: 'grade', elev: '50', grade: '' }, shots: 'elev', stakes: [{ sta: '1', shot: '48.80' }, { sta: '2' }, { sta: '3', off: 'xx', shot: '1' }] });
  assert.equal(r.rows[0].cfText, 'F 1.20');
  assert.match(r.rows[1].error, /shot elevation/);
  assert.match(r.rows[2].error, /offset/);
  const noHi = computeGradeSheet({ design: { mode: 'grade', elev: '50' }, shots: 'rod', stakes: [{ sta: '1', shot: '4' }] });
  assert.match(noHi.rows[0].error, /HI/);
});

test('the example sheet works out and prints on both papers', () => {
  for (const units of ['ft', 'm']) {
    const g = exampleGradeSheet(units);
    const r = computeGradeSheet(g, units);
    assert.ok(r.rows.length > 4 && r.rows.every((x) => !x.error), JSON.stringify(r.rows.find((x) => x.error)));
    const j = { units, quick: true, name: 'Quick work' };
    for (const [paper, narrow] of [['letter', false], ['fieldbook', true], ['fieldbookOnLetter', true]]) {
      const bytes = reportPDF(gradeReport(j, g, r, { narrow, date: new Date(2026, 11, 11) }), paper, { evenPages: true });
      const head = new TextDecoder().decode(bytes.slice(0, 8));
      assert.ok(head.startsWith('%PDF-'), `${units} ${paper}`);
    }
  }
});

test('a cut or fill of exactly half a unit rounds away from zero', () => {
  // Found by the 50-digit audit: 102.625 − 102.62 is 0.004999… in binary, which showed ON GRADE
  const r = computeGradeSheet({ design: { mode: 'grade', elev: '102.625' }, shots: 'elev', stakes: [{ sta: 'A', shot: '102.62' }, { sta: 'B', shot: '102.63' }] });
  assert.equal(r.rows[0].cfText, 'F 0.01');
  assert.equal(r.rows[1].cfText, 'C 0.01');
  // Grade rod 103.75 − 102.005 = 1.745 exactly, not 1.74499…
  const g = computeGradeSheet({ design: { mode: 'grade', elev: '102.005' }, shots: 'rod', hi: '103.75', stakes: [{ sta: 'A', shot: '1' }] });
  assert.equal(g.rows[0].gradeRod, 1.745);
});
