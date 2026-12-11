import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanFix, formatLatLon, accuracyText, geoText, mapsUrl, directionsUrl, parseLatLon, isRough, fixErrorText, getFix } from '../js/geo.js';

const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

test('cleanFix reads a browser position and rejects bad ones', () => {
  const g = cleanFix({ coords: { latitude: 40.7127753, longitude: -74.0059728, accuracy: 6.4, altitude: null }, timestamp: Date.UTC(2026, 11, 10, 15, 0) });
  assert.deepEqual(g, { lat: 40.7127753, lon: -74.0059728, acc: 6.4, time: '2026-12-10T15:00:00.000Z', src: 'gps' });
  assert.equal(cleanFix({ coords: { latitude: 95, longitude: 0 } }), null);
  assert.equal(cleanFix({ lat: NaN, lon: 1 }), null);
  assert.equal(cleanFix(null), null);
  assert.equal(cleanFix({ lat: 1, lon: 2, acc: 0 }).acc, null);
  assert.equal(cleanFix({ lat: 1, lon: 2, alt: 12.5 }).alt, 12.5);
});

test('formats coordinates, accuracy and the report line', () => {
  const g = { lat: 40.7127753, lon: -74.0059728, acc: 6.4, src: 'gps' };
  assert.equal(formatLatLon(g), '40.712775, -74.005973');
  assert.equal(accuracyText(g), '±6 m');
  assert.equal(accuracyText(g, 'ft'), '±21 ft');
  assert.equal(geoText(g, 'm'), '40.712775, -74.005973 ±6 m (phone GPS)');
  assert.equal(geoText({ lat: 1, lon: 2, acc: null, src: 'typed' }), '1.000000, 2.000000 (entered)');
  assert.equal(geoText(null), '');
  assert.equal(isRough({ acc: 45 }), true);
  assert.equal(isRough({ acc: 8 }), false);
});

test('map links point at the spot', () => {
  const g = { lat: 40.7127753, lon: -74.0059728 };
  assert.equal(mapsUrl(g), 'https://www.google.com/maps/search/?api=1&query=40.712775%2C-74.005973');
  assert.equal(directionsUrl(g), 'https://www.google.com/maps/dir/?api=1&destination=40.712775%2C-74.005973&travelmode=driving');
});

test('parses typed latitude and longitude in common forms', () => {
  const want = { lat: 40 + 42 / 60 + 46.1 / 3600, lon: -(74 + 0 / 60 + 21.6 / 3600) };
  for (const s of ['40 42 46.1 N, 74 0 21.6 W', 'N40°42\'46.1" W74°00\'21.6"', '40°42\'46.1"N 74°00\'21.6"W', '40 42 46.1 N 74 0 21.6 W']) {
    const p = parseLatLon(s);
    assert.ok(p, s);
    near(p.lat, want.lat); near(p.lon, want.lon);
  }
  assert.deepEqual(parseLatLon('40.7128, -74.0060'), { lat: 40.7128, lon: -74.006 });
  assert.deepEqual(parseLatLon('40.7128 -74.0060'), { lat: 40.7128, lon: -74.006 });
  assert.deepEqual(parseLatLon('-33.8568, 151.2153'), { lat: -33.8568, lon: 151.2153 });
  const dm = parseLatLon('40 42.768 N, 74 0.36 W');
  near(dm.lat, 40.7128); near(dm.lon, -74.006);
  for (const bad of ['', 'hello', '95, 10', '40, 200', '40 61 0 N, 74 0 0 W', '40 N, 74 S', '-40 N, 74 W', '40.5 30 N, 74 W', '1 2 3']) {
    assert.equal(parseLatLon(bad), null, bad);
  }
});

test('error text and a browser without location', async () => {
  assert.match(fixErrorText({ code: 1 }), /blocked/);
  assert.match(fixErrorText({ code: 3 }), /too long/);
  if (typeof navigator === 'undefined' || !navigator.geolocation) await assert.rejects(getFix(), /cannot share/);
});
