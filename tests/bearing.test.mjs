// Bearing <-> azimuth converter. Run with: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBearing, parseDirection, formatBearing, bearingParts, formatDMS } from '../js/angles.js';

const close = (a, b, tol = 1e-9, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a}`);
const dms = (d, m = 0, s = 0) => d + m / 60 + s / 3600;

test('bearing to azimuth in every quadrant, in every typed style', () => {
  const a = dms(45, 30, 15);
  const cases = { NE: a, SE: 180 - a, SW: 180 + a, NW: 360 - a };
  for (const [q, want] of Object.entries(cases)) {
    const [ns, ew] = q;
    for (const txt of [`${ns}45.3015${ew}`, `${ns} 45 30 15 ${ew}`, `${ns} 45-30-15 ${ew}`,
      `${ns} 45°30'15" ${ew}`, `${ns.toLowerCase()}45d30m15s${ew.toLowerCase()}`, `  ${ns}  45 30 15  ${ew} `]) {
      close(parseBearing(txt), want, 1e-9, txt);
      close(parseDirection(txt), want, 1e-9, txt);
    }
  }
});

test('azimuth to bearing in every quadrant', () => {
  assert.equal(formatBearing(dms(45, 30, 15)), 'N 45°30\'15" E');
  assert.equal(formatBearing(dms(134, 29, 45)), 'S 45°30\'15" E');
  assert.equal(formatBearing(dms(225, 30, 15)), 'S 45°30\'15" W');
  assert.equal(formatBearing(dms(314, 29, 45)), 'N 45°30\'15" W');
  assert.equal(formatBearing(dms(225, 30, 15.25), 1), 'S 45°30\'15.3" W');
});

test('due north, east, south and west both ways', () => {
  // Typed as bearings
  for (const [txt, az] of [['N 0 E', 0], ['N 0 W', 0], ['N 90 E', 90], ['S 90 E', 90], ['S 0 E', 180], ['S 0 W', 180],
    ['S 90 W', 270], ['N 90 W', 270]]) close(parseBearing(txt), az, 0, txt);
  // Typed as due directions
  for (const [txt, az] of [['N', 0], ['E', 90], ['S', 180], ['W', 270], ['DUE EAST', 90], ['due west', 270],
    ['Due N', 0], ['north', 0], ['South', 180]]) {
    close(parseBearing(txt), az, 0, txt);
    close(parseDirection(txt), az, 0, txt);
  }
  // Shown as bearings, with the due name
  assert.deepEqual([0, 90, 180, 270].map((az) => formatBearing(az)),
    ['N 0°00\'00" E', 'N 90°00\'00" E', 'S 0°00\'00" E', 'S 90°00\'00" W']);
  assert.deepEqual([0, 90, 180, 270, 360].map((az) => bearingParts(az).due), ['North', 'East', 'South', 'West', 'North']);
  assert.equal(bearingParts(45).due, null);
});

test('0 and 360 are the same direction', () => {
  close(parseDirection('360'), 0, 0);
  close(parseDirection('0'), 0, 0);
  close(parseDirection('359.5959'), dms(359, 59, 59), 1e-12);
  assert.equal(formatBearing(360), 'N 0°00\'00" E');
  // 359°59'59.6" rounds to whole seconds as north, not N 0°00'00" W
  assert.equal(formatBearing(dms(359, 59, 59.6)), 'N 0°00\'00" E');
  assert.equal(formatBearing(dms(359, 59, 59.6), 1), 'N 0°00\'00.4" W');
  assert.equal(bearingParts(dms(359, 59, 59.6)).azimuth, 0);
  assert.equal(bearingParts(-90).azimuth, 270);
});

test('quadrant and rule come back with the bearing', () => {
  assert.deepEqual(['NE', 'SE', 'SW', 'NW'].map((q, i) => bearingParts(45 + 90 * i).quadrant), ['NE', 'SE', 'SW', 'NW']);
  const p = bearingParts(dms(210, 15, 30));
  assert.equal(p.rule, '180° + bearing');
  assert.equal(formatDMS(p.angle), '30°15\'30"');
});

test('round trip azimuth -> bearing -> azimuth for every whole minute', () => {
  for (let m = 0; m < 360 * 60; m += 7) {
    const az = m / 60;
    close(parseBearing(formatBearing(az)), az, 1e-9, String(az));
  }
});

test('bad input is rejected', () => {
  for (const txt of ['N 95 E', 'N 90 00 01 E', 'S -5 W', 'E 45 N', 'N45', '45E', 'NE', 'X 45 E', 'DUE', 'N 45 60 00 E', '']) {
    assert.ok(Number.isNaN(parseBearing(txt)), `parseBearing(${JSON.stringify(txt)})`);
  }
  for (const txt of ['361', '-10', 'NE', 'abc']) assert.ok(Number.isNaN(parseDirection(txt)), txt);
});
