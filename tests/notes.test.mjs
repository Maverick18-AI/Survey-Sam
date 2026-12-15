import test from 'node:test';
import assert from 'node:assert/strict';
import { notesToText, parseTieDirection, tieGeometry, tieSheetText } from '../js/notes.js';

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `expected ${b}, got ${a}`);

test('field notes group by day in time order', () => {
  const txt = notesToText([
    { time: '2026-12-03T15:10:00', text: 'Set CP-101 mag nail', tag: 'Set' },
    { time: '2026-12-02T13:00:00', text: 'Clear, 40F\nwind light', tag: 'Weather' },
    { time: '2026-12-03T14:00:00', text: 'Found IP at NE corner', tag: '' },
  ]);
  const lines = txt.split('\n');
  assert.equal(lines[0], 'FIELD NOTES');
  assert.ok(txt.indexOf('Clear, 40F') < txt.indexOf('Found IP'));
  assert.ok(txt.indexOf('Found IP') < txt.indexOf('Set CP-101'));
  assert.ok(txt.includes('[Weather] Clear, 40F'));
  assert.ok(txt.includes('       wind light'));
  assert.equal(lines.filter((l) => /DECEMBER/.test(l)).length, 2);
});

test('tie directions: bearings, azimuths and cardinal words', () => {
  close(parseTieDirection('N45E').az, 45);
  close(parseTieDirection('225').az, 225);
  const ne = parseTieDirection('ne');
  close(ne.az, 45); assert.equal(ne.approx, true);
  assert.ok(Number.isNaN(parseTieDirection('').az));
});

test('tie geometry places ties to scale and spreads unknown directions', () => {
  const g = tieGeometry([
    { object: 'Hydrant', dist: '10', dir: 'E' },
    { object: 'Pole', dist: '20', dir: '' },
    { object: 'Blank', dist: '', dir: 'N' },
  ]);
  assert.equal(g.length, 2);
  close(g[0].e, 10, 1e-9); close(g[0].n, 0, 1e-9);
  assert.equal(g[1].guessed, true);
  close(Math.hypot(g[1].n, g[1].e), 20, 1e-9);
});

test('tie sheet text', () => {
  const t = tieSheetText({ name: 'CP-101', mark: 'Mag nail', n: '5000.00', e: '5000.00', z: '102.45', location: 'Curb, NE corner', ties: [{ object: 'FH', dist: '12.4', dir: 'S 45 00 00 W' }, { object: 'UP #12', dist: '30', dir: 'NW' }] });
  assert.match(t, /CONTROL POINT CP-101/);
  assert.match(t, /1\. FH: 12\.40 ft  S 45°00'00" W/);
  assert.match(t, /2\. UP #12: 30\.00 ft  NW/);
});

import { tieInverse, resolveTie, tieCheckText } from '../js/notes.js';
import { tieReport } from '../js/reports.js';

const cp = { name: '100', n: '5000.000', e: '5000.000' };

test('tie distance and direction fill in by inverse from coordinates', () => {
  // 3-4-5 triangle: 30 north, 40 east -> 50.00, az 53.1301 deg
  const t = { object: 'Hydrant', dist: '', dir: '', n: '5030.000', e: '5040.000' };
  const inv = tieInverse(cp, t);
  close(inv.dist, 50, 1e-9);
  close(inv.az, Math.atan2(40, 30) * 180 / Math.PI, 1e-9);
  const r = resolveTie(cp, t);
  assert.equal(r.distSrc, 'computed');
  assert.equal(r.dirSrc, 'computed');
  close(r.dist, 50, 1e-9);
  assert.ok(Number.isNaN(r.check));
});

test('a typed distance is kept and checked against the inverse', () => {
  const r = resolveTie(cp, { object: 'Pole', dist: '49.96', dir: '', n: '5030', e: '5040' });
  assert.equal(r.distSrc, 'measured');
  close(r.dist, 49.96);
  close(r.check, -0.04, 1e-9);
  assert.equal(tieCheckText(r), 'calc 50.00, diff -0.04');
});

test('a typed bearing wins, a rough word gives way to the inverse', () => {
  const t = { dist: '', n: '5030', e: '5040' };
  assert.equal(resolveTie(cp, { ...t, dir: 'N 10 00 00 E' }).dirSrc, 'typed');
  close(resolveTie(cp, { ...t, dir: 'N 10 00 00 E' }).az, 10);
  const r = resolveTie(cp, { ...t, dir: 'NE' });
  assert.equal(r.dirSrc, 'computed');
  assert.equal(r.approx, false);
});

test('no inverse without both sets of coordinates or for a zero distance', () => {
  assert.equal(tieInverse(cp, { n: '5030', e: '' }), null);
  assert.equal(tieInverse({ n: '', e: '5000' }, { n: '5030', e: '5040' }), null);
  assert.equal(tieInverse(cp, { n: '5000', e: '5000' }), null);
  // old ties saved before coordinates existed still work
  const r = resolveTie(cp, { object: 'Mailbox', dist: '40.15', dir: 'N' });
  assert.equal(r.calc, null); close(r.dist, 40.15); close(r.az, 0);
});

test('sketch, tie sheet and PDF use computed ties and show the check', () => {
  const c = { ...cp, mark: 'Mag nail', ties: [
    { object: 'Hydrant', dist: '', dir: '', pt: '201', n: '5030', e: '5040' },
    { object: 'Pole', dist: '49.96', dir: '', n: '5030', e: '5040' },
  ] };
  const g = tieGeometry(c.ties, c);
  assert.equal(g.length, 2);
  close(g[0].n, 30, 1e-9); close(g[0].e, 40, 1e-9);
  assert.equal(g[0].guessed, false);
  const txt = tieSheetText(c, { units: 'ft', dirMode: 'bearing' });
  assert.match(txt, /1\. Hydrant: 50\.00 ft  N 53°07'48" E  \(calc; to pt 201\)/);
  assert.match(txt, /2\. Pole: 49\.96 ft  N 53°07'48" E  \(calc 50\.00, diff -0\.04\)/);
  assert.match(txt, /calc = computed by inverse/);
  const rep = tieReport({ units: 'ft', dirMode: 'bearing', name: 'J', points: [] }, c);
  const table = rep.blocks.find((b) => b.type === 'table');
  assert.equal(table.cols.length, 5);
  assert.deepEqual(table.rows[0].cells, ['1', 'Hydrant (pt 201)', '50.00 c', "N 53°07'48\" E", '']);
  assert.equal(table.rows[1].cells[4], '-0.04');
});
