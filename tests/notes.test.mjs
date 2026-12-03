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
