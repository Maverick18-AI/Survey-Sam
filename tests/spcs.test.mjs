// State plane conversions, checked against PROJ (pyproj 3.8, EPSG NAD83 state plane
// definitions, meters) for a spread of Lambert and transverse Mercator zones.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ZONES, zoneByCode, toGrid, fromGrid, US_FT } from '../js/spcs.js';

// [zone, lat, lon, northing m, easting m] from pyproj EPSG:4269 -> EPSG:321xx/269xx
const REF = [
  [3101, 42.6526, -73.7562, 424351.5738, 210984.783],     // New York East (TM), Albany
  [3702, 40.4406, -79.9959, 125368.1115, 409480.5184],    // Pennsylvania South (LCC), Pittsburgh
  [405, 34.0522, -118.2437, 561280.6456, 1977499.7214],   // California V (LCC), Los Angeles
  [4203, 30.2672, -97.7431, 3069475.0718, 949218.0486],   // Texas Central (LCC), Austin
  [901, 28.5384, -81.3789, 465931.5916, 162919.602],      // Florida East (TM), Orlando
  [3401, 41.4993, -81.6944, 203820.4463, 667262.0929],    // Ohio North (LCC), Cleveland
  [2113, 42.2808, -83.743, 86920.4203, 4051441.0469],     // Michigan South (LCC), Ann Arbor
];

test('lat/long to state plane matches PROJ to the millimeter', () => {
  for (const [z, lat, lon, n, e] of REF) {
    const g = toGrid(z, lat, lon);
    assert.ok(Math.abs(g.n - n) < 0.001 && Math.abs(g.e - e) < 0.001, `zone ${z}: got ${g.n}, ${g.e}`);
  }
});

test('state plane back to lat/long round-trips', () => {
  for (const [z, lat, lon, n, e] of REF) {
    const g = fromGrid(z, n, e);
    assert.ok(Math.abs(g.lat - lat) < 1e-8 && Math.abs(g.lon - lon) < 1e-8, `zone ${z}`);
  }
});

test('US survey feet are meters times 3937/1200', () => {
  const [z, lat, lon, n, e] = REF[0];
  const g = toGrid(z, lat, lon, 'usft');
  assert.ok(Math.abs(g.n - n / US_FT) < 0.001 && Math.abs(g.e - e / US_FT) < 0.001);
  const i = toGrid(z, lat, lon, 'ift');
  assert.ok(Math.abs(i.e - e / 0.3048) < 0.001);
});

test('every zone converts and round-trips near its origin', () => {
  assert.equal(ZONES.length, 122);
  for (const z of ZONES) {
    const lat = z.lat0 + 1.2, lon = z.lon0 + 0.9;
    const g = toGrid(z, lat, lon);
    const b = fromGrid(z, g.n, g.e);
    assert.ok(Math.abs(b.lat - lat) < 1e-9 && Math.abs(b.lon - lon) < 1e-9, `${z.code} ${z.name}`);
  }
  assert.equal(zoneByCode('3101').name, 'New York East');
});
