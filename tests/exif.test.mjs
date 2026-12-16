import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readExif, readExifFile, writeJpegGps, gpsSegment } from '../js/exif.js';
import { geoText, sourceText } from '../js/geo.js';

const sample = (n) => new Uint8Array(readFileSync(new URL(`./samples/${n}`, import.meta.url)));
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, `${a} vs ${b}`);

test('reads GPS, altitude, accuracy and time taken from a phone JPEG (little-endian EXIF)', () => {
  const { gps, taken } = readExif(sample('gps-photo.jpg'));
  near(gps.lat, 40 + 42 / 60 + 46.08 / 3600);
  near(gps.lon, -(74 + 21.6 / 3600));
  near(gps.alt, 10.5);
  near(gps.acc, 4);
  assert.equal(taken.getFullYear(), 2026);
  assert.equal(taken.getHours(), 14);
  assert.equal(taken.getMinutes(), 3);
});

test('a photo with no GPS gives gps null but still its time taken', () => {
  const { gps, taken } = readExif(sample('no-gps-photo.jpg'));
  assert.equal(gps, null);
  assert.equal(taken.getHours(), 9);
});

test('files with no EXIF at all give nothing and do not throw', () => {
  assert.deepEqual(readExif(new Uint8Array([0xFF, 0xD8, 0xFF, 0xD9])), { gps: null, taken: null });
  assert.deepEqual(readExif(new Uint8Array(0)), { gps: null, taken: null });
  assert.deepEqual(readExif(new TextEncoder().encode('Exif\0\0junk that is not tiff')), { gps: null, taken: null });
});

test('0,0 (no fix written by some phones) is treated as no location', () => {
  const b = writeJpegGps(new Uint8Array([0xFF, 0xD8, 0xFF, 0xD9]), { lat: 0, lon: 0 });
  assert.equal(readExif(b).gps, null);
});

test('writing GPS into a JPEG round-trips through the reader, every quadrant', () => {
  const jfif = new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0, 4, 1, 2, 0xFF, 0xDA, 0, 2, 9, 9, 0xFF, 0xD9]);
  for (const [lat, lon] of [[40.712776, -74.005974], [-33.8568, 151.2153], [51.5, 0.12], [-0.5, -78.49]]) {
    const out = writeJpegGps(jfif, { lat, lon, alt: -3.25, acc: 6 });
    // APP0 stays first, image data untouched at the end
    assert.deepEqual([...out.subarray(0, 4)], [0xFF, 0xD8, 0xFF, 0xE0]);
    assert.deepEqual([...out.subarray(out.length - 6)], [0xFF, 0xDA, 0, 2, 9, 9, 0xFF, 0xD9].slice(2));
    const { gps } = readExif(out);
    near(gps.lat, lat, 1e-7); near(gps.lon, lon, 1e-7);
    near(gps.alt, -3.25); near(gps.acc, 6);
  }
});

test('writing replaces an existing EXIF block instead of adding a second', () => {
  const once = writeJpegGps(sample('gps-photo.jpg'), { lat: 10, lon: 20 });
  const twice = writeJpegGps(once, { lat: 11, lon: 21 });
  assert.equal(twice.length, once.length);
  near(readExif(twice).gps.lat, 11);
});

test('seconds that round to 60 carry into minutes', () => {
  const seg = gpsSegment({ lat: 40.99999999, lon: -74.99999999 });
  const { gps } = readExif(new Uint8Array([0xFF, 0xD8, ...seg, 0xFF, 0xD9]));
  near(gps.lat, 41, 1e-6); near(gps.lon, -75, 1e-6);
});

test('not a JPEG: returned unchanged', () => {
  const png = new Uint8Array([0x89, 0x50, 0x4E, 0x47]);
  assert.equal(writeJpegGps(png, { lat: 1, lon: 2 }), png);
});

test('readExifFile reads a Blob', async () => {
  const { gps } = await readExifFile(new Blob([sample('gps-photo.jpg')]));
  near(gps.lat, 40.71280, 1e-4);
});

test('source labels', () => {
  assert.equal(sourceText({ src: 'exif' }), 'photo GPS');
  assert.equal(sourceText({ src: 'gps' }), 'phone GPS');
  assert.equal(sourceText({ src: 'typed' }), 'entered');
  assert.equal(geoText({ lat: 1, lon: 2, acc: 5, src: 'exif' }), '1.000000, 2.000000 ±5 m (photo GPS)');
});

test('photo log CSV has lat/long per photo, oldest first, and quotes commas', async () => {
  const { photosToCSV } = await import('../js/photo-log.js');
  const csv = photosToCSV([
    { name: 'b.jpg', time: '2026-12-15T15:00:00Z', tag: 'MH-7', caption: 'rim, north', geo: { lat: 40.5, lon: -74.25, acc: 3.048, alt: 30.48, src: 'exif' } },
    { name: 'a.jpg', time: '2026-12-15T14:00:00Z', tag: '', caption: '' },
  ], 'ft').trim().split('\r\n');
  assert.equal(csv[0], 'File,Taken,Tag,Caption,Latitude,Longitude,Accuracy (ft),Altitude (ft),Location source');
  assert.equal(csv[1], 'a.jpg,2026-12-15T14:00:00Z,,,,,,,none');
  assert.equal(csv[2], 'b.jpg,2026-12-15T15:00:00Z,MH-7,"rim, north",40.5000000,-74.2500000,10.0,100.00,photo GPS');
});

test('photo log PDF lists each photo with its lat/long', async () => {
  const { photosReport, tieReport } = await import('../js/reports.js');
  const j = { name: 'Job', units: 'ft', photos: [{ id: '1', name: 'a.jpg', time: '2026-12-15T14:00:00Z', tag: 'CP1', caption: 'nail', geo: { lat: 40.5, lon: -74.25, acc: 5, src: 'exif' } }, { id: '2', time: '2026-12-15T15:00:00Z' }] };
  const r = photosReport(j, j.photos);
  const table = r.blocks.find((b) => b.type === 'table');
  assert.equal(table.rows.length, 2);
  assert.match(table.rows[0].cells[3], /40\.500000, -74\.250000 ±16 ft\nphoto GPS/);
  assert.equal(table.rows[1].cells[3], 'No location');
  assert.match(r.sub, /2 photos, 1 with location/);
  const t = tieReport(j, { name: 'cp1', ties: [] });
  assert.ok(t.blocks.some((b) => b.type === 'text' && /Photos: nail at 40\.500000, -74\.250000/.test(b.text)));
});
