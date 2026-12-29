// Points to KMZ (js/kmz.js): placing points on the earth, the KML text and the zip.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { kmzRef, placePoints, mappable, looksLocal, pointsToKML, makeKMZ, crc32 } from '../js/kmz.js';
import { toGrid, US_FT } from '../js/spcs.js';

// A 1,000 ft or so tract near Albany, NY
const LL = { 1: [42.6526, -73.7562], 2: [42.6554, -73.7562], 3: [42.6554, -73.7525] };
const grid = (units = 'usft') => Object.entries(LL).map(([name, [lat, lon]]) => ({ name, ...toGrid(3101, lat, lon, units), z: 100, desc: 'IPF' }));
// The same tract on assumed 5000/5000 coordinates, turned 10 degrees
const assumed = () => {
  const g = grid(), t = 10 * Math.PI / 180;
  return g.map((p) => { const n = p.n - g[0].n, e = p.e - g[0].e; return { ...p, n: 5000 + n * Math.cos(t) - e * Math.sin(t), e: 5000 + n * Math.sin(t) + e * Math.cos(t) }; });
};
const job = (over) => ({ units: 'ft', points: [], files: [], monuments: [], ties: [], photos: [], ...over });
const offFt = (p, [lat, lon]) => Math.hypot((p.lat - lat) * 111100, (p.lon - lon) * 111320 * Math.cos(lat * Math.PI / 180)) / US_FT;

test('state plane points land where they came from, in every grid unit', () => {
  for (const units of ['usft', 'ift', 'm']) {
    const ref = kmzRef(job({ geoRef: { mode: 'spc', zone: 3101, units } }));
    assert.equal(ref.units, units);
    for (const p of placePoints(grid(units), ref)) assert.ok(offFt(p, LL[p.name]) < 0.001, `${units} ${p.name}`);
  }
});

test('local points are placed and turned from two known points', () => {
  const points = assumed();
  const j = job({ points, kmz: { anchors: [{ pt: '1', ll: '42.6526, -73.7562' }, { pt: '3', ll: '42.6554, -73.7525' }] } });
  const ref = kmzRef(j);
  assert.equal(ref.kind, 'anchors');
  assert.ok(ref.fit.rotated);
  for (const p of placePoints(points, ref)) assert.ok(offFt(p, LL[p.name]) < 0.5, `${p.name}: ${offFt(p, LL[p.name])}`);
});

test('one known point places the job without turning it', () => {
  const j = job({ points: assumed(), kmz: { anchors: [{ pt: '1', ll: '42.6526, -73.7562', file: '' }, { pt: '', ll: '' }] } });
  const ref = kmzRef(j), [a] = placePoints(j.points, ref);
  assert.ok(offFt(a, LL[1]) < 0.001);
  assert.equal(ref.fit.rotated, false);
});

test('a known point is read from the file it was typed for, not another point with its number', () => {
  const j = job({ points: [{ name: '1', n: 1, e: 1 }], files: [{ id: 'f1', name: 'a.csv', added: '', points: assumed() }],
    kmz: { anchors: [{ pt: '1', ll: '42.6526, -73.7562', file: 'f1' }] } });
  assert.ok(offFt(placePoints(j.files[0].points, kmzRef(j))[0], LL[1]) < 0.001);
});

test('control ties with GPS place a local job, and typed points win over them', () => {
  const p = assumed()[0];
  const j = job({ points: assumed(), ties: [{ name: '1', n: String(p.n), e: String(p.e), geo: { lat: 42.6526, lon: -73.7562 } }, { name: '9', n: '', e: '', geo: { lat: 1, lon: 1 } }] });
  assert.equal(kmzRef(j).kind, 'gps');
  assert.equal(kmzRef(j).fit.n, 1);
  j.kmz = { anchors: [{ pt: '1', ll: '40, -75' }] };
  assert.equal(kmzRef(j).kind, 'anchors');
  assert.equal(kmzRef(job({ points: assumed() })), null);
});

test('blank coordinates are not zero, and small ones look local', () => {
  assert.equal(mappable([{ n: '', e: '' }, { n: 5, e: null }, { n: '5', e: 0 }]).length, 1);
  assert.equal(looksLocal(assumed()), true);
  assert.equal(looksLocal(grid()), false);
  assert.equal(looksLocal([]), false);
});

test('KML is lon,lat with elevation in meters, and job text is escaped', () => {
  const kml = pointsToKML([{ name: 'A&B', desc: '1/2" <REBAR>\u0001', n: 1, e: 2, z: 100, lat: 42.5, lon: -73.5 }, { name: '2', desc: '', n: 1, e: 2, z: NaN, lat: 42, lon: -73 }], { name: 'Smith & Sons', units: 'usft' });
  assert.match(kml, /<coordinates>-73\.500000000,42\.500000000,30\.480<\/coordinates>/);
  assert.match(kml, /<coordinates>-73\.000000000,42\.000000000,0<\/coordinates>/);
  assert.match(kml, /<name>A&amp;B<\/name>/);
  assert.match(kml, /<name>Smith &amp; Sons<\/name>/);
  assert.match(kml, /&amp;lt;REBAR&amp;gt;/); // escaped for HTML, then for XML
  assert.ok(!kml.includes('\u0001'));
  assert.equal((kml.match(/Elev/g) || []).length, 1);
});

test('the KMZ is a sound zip with doc.kml first', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const bytes = makeKMZ(placePoints(grid(), kmzRef(job({ geoRef: { mode: 'spc', zone: 3101, units: 'usft' } }))), { name: 'Lot 14' });
  const v = new DataView(bytes.buffer);
  assert.equal(v.getUint32(0, true), 0x04034b50);
  assert.equal(new TextDecoder().decode(bytes.subarray(30, 37)), 'doc.kml');
  assert.equal(v.getUint32(bytes.length - 22, true), 0x06054b50);
  assert.equal(v.getUint16(bytes.length - 12, true), 2);
  // Let a real unzip check it where there is one
  const f = join(mkdtempSync(join(tmpdir(), 'kmz-')), 'a.kmz');
  writeFileSync(f, bytes);
  try { execFileSync('unzip', ['-tq', f]); } catch (e) { if (e.code !== 'ENOENT') throw e; }
});
