import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  detectFormat, guessDelimiter, guessOrder, hasHeader, parsePointFile, parseRW5, parseJobXML, parseGSI,
  readCollectorFile, unitScale, scalePoints, FT_US,
} from '../js/collector.js';
import { computeTraverse } from '../js/traverse.js';
import { computeLevel } from '../js/level.js';

const sample = (f) => readFileSync(new URL(`./samples/${f}`, import.meta.url), 'utf8');
const near = (a, b, tol = 1e-6, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} vs ${b}`);
const byName = (pts) => Object.fromEntries(pts.map((p) => [p.name, p]));

test('detects each format by name and by content', () => {
  assert.equal(detectFormat(sample('carlson_sample.rw5')), 'rw5');
  assert.equal(detectFormat(sample('trimble_sample.jxl')), 'jobxml');
  assert.equal(detectFormat(sample('leica_points_gsi8.gsi')), 'gsi');
  assert.equal(detectFormat(sample('leica_points_gsi16.gsi')), 'gsi');
  assert.equal(detectFormat(sample('leica_level_dna.gsi')), 'gsi');
  assert.equal(detectFormat(sample('points_penzd_header.csv')), 'csv');
  assert.equal(detectFormat('anything', 'JOB.RW5'), 'rw5');
});

test('point file: header row sets the column order (PENZD) and quotes keep commas', () => {
  const t = sample('points_penzd_header.csv');
  assert.equal(guessDelimiter(t), 'comma');
  assert.equal(hasHeader(t, 'comma'), true);
  assert.equal(guessOrder(t), 'PENZD');
  const { points, errors } = parsePointFile(t);
  assert.deepEqual(errors, []);
  assert.deepEqual(points[0], { name: '101', n: 6000, e: 5000, z: 100.25, desc: 'IP FND' });
  assert.equal(points[1].z, '');
  assert.equal(points[1].desc, 'MAG NAIL, SET');
});

test('point file: tab separated NEZ with no point numbers gets numbered 1, 2...', () => {
  const t = sample('nez_tab.txt');
  assert.equal(guessDelimiter(t), 'tab');
  assert.equal(guessOrder(t), 'NEZ');
  const { points } = parsePointFile(t);
  assert.deepEqual(points.map((p) => p.name), ['1', '2']);
  assert.equal(points[1].n, 5010); assert.equal(points[1].z, 101.5);
  assert.deepEqual(parsePointFile(t, { start: 500 }).points.map((p) => p.name), ['500', '501']);
});

test('point file: space separated PNEZD keeps a multi-word description', () => {
  const t = sample('pnezd_space.txt');
  assert.equal(guessDelimiter(t), 'space');
  assert.equal(guessOrder(t), 'PNEZD');
  const { points } = parsePointFile(t);
  assert.equal(points[0].desc, 'TOP BANK');
  assert.equal(points[1].e, 6001);
});

test('point file: a chosen order overrides the guess, bad lines are reported', () => {
  const { points, errors } = parsePointFile('1,100,200,5\n2,abc,1,1\n', { order: 'PENZ', header: false });
  assert.deepEqual(points, [{ name: '1', n: 200, e: 100, z: 5, desc: '' }]);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /Line 2/);
});

test('RW5: stored points, reduced side shots with HI/HR, and GPS grid points', () => {
  const r = parseRW5(sample('carlson_sample.rw5'));
  assert.equal(r.units, 'usft');
  assert.deepEqual(r.errors, []);
  const p = byName(r.points);
  // 101: backsight azimuth 90°, AR 270° -> azimuth 0°, 50 ft level
  near(p['101'].n, 5050); near(p['101'].e, 5000); near(p['101'].z, 100);
  assert.equal(p['101'].desc, 'IP FND');
  // 102: azimuth 45°, zenith 85°, SD 100 -> HD 99.6195, rise 8.7156
  const hd = 100 * Math.sin((85 * Math.PI) / 180), dz = 100 * Math.cos((85 * Math.PI) / 180);
  near(p['102'].n, 5000 + hd * Math.SQRT1_2); near(p['102'].e, 5000 + hd * Math.SQRT1_2); near(p['102'].z, 100 + dz);
  // Traverse shots reduce to the square's corners
  near(p['2'].n, 5100); near(p['2'].e, 5000);
  near(p['3'].n, 5100); near(p['3'].e, 5100);
  near(p['4'].n, 5000); near(p['4'].e, 5100);
  // Shots to stored points 1 and 4 are checks; the stored values stay
  assert.deepEqual([p['1'].z, p['4'].z], [100, 100]);
  assert.deepEqual(r.checks.map((c) => c.name), ['4', '1']);
  r.checks.forEach((c) => { near(c.dN, 0); near(c.dE, 0); assert.ok(Number.isNaN(c.dZ), 'no HI at setups 3 and 4, so no elevation check'); });
  // GS line written as a comment
  assert.deepEqual(p['200'], { name: '200', n: 5200, e: 5300, z: 101.25, desc: 'GPS CHK' });
});

test('RW5: TR shots become an angles-right loop that closes', () => {
  const { traverse: t } = parseRW5(sample('carlson_sample.rw5'));
  assert.equal(t.start, '1'); assert.equal(t.backsight, '4'); assert.equal(t.kind, 'loop');
  near(t.bsAz, 90);
  assert.deepEqual(t.rows.map((r) => r.to), ['2', '3', '4', '1']);
  t.rows.forEach((row) => { near(row.angle, 270); near(row.dist, 100); });
  const res = computeTraverse({
    kind: 'loop', method: 'anglesRight', startN: 5000, startE: 5000, bsDir: '90.0000',
    rows: t.rows.map((x) => ({ to: x.to, angle: String(x.angle), dir: '', dist: String(x.dist) })),
  });
  near(res.linear, 0, 1e-9, 'linear misclosure');
  near(res.area, 10000, 1e-6, 'area');
});

test('RW5: angle left, azimuth and backsight from a known point', () => {
  const t = [
    'SP,PN1,N 0,E 0,EL0',
    'SP,PN9,N 100,E 0,EL0',
    'OC,OP1',
    'BK,OP1,BP9,BC10.0000',
    'SS,OP1,FP2,AL280.0000,ZE90.0000,HD10',  // angle right 90 -> east
    'SS,OP1,FP3,AZ180.0000,ZE90.0000,HD10',
  ].join('\n');
  const p = byName(parseRW5(t).points);
  near(p['2'].n, 0); near(p['2'].e, 10);
  near(p['3'].n, -10); near(p['3'].e, 0);
});

test('JobXML: skips deleted records, decodes entities, values are meters', () => {
  const r = parseJobXML(sample('trimble_sample.jxl'));
  assert.equal(r.displayUnits, 'usft');
  assert.deepEqual(r.points.map((p) => p.name), ['1', '3']);
  const p = byName(r.points);
  assert.equal(p['3'].desc, 'IP & CAP');
  assert.equal(p['3'].z, '');
  // Converted to US feet for a feet job: 1524.003048 m = 5000 US ft
  const k = unitScale('m', 'ft', 'usft');
  near(k, 1 / FT_US);
  const ft = byName(scalePoints(r.points, k));
  near(ft['1'].n, 5000, 1e-5); near(ft['1'].z, 100, 1e-4); near(ft['3'].n, 5100, 1e-4);
});

test('JobXML: a Check-class record does not replace the point', () => {
  const x = `<JOBFile><FieldBook>
    <PointRecord><Name>5</Name><Classification>Normal</Classification><Grid><North>100</North><East>200</East></Grid></PointRecord>
    <PointRecord><Name>5</Name><Classification>Check</Classification><Grid><North>100.01</North><East>200.01</East></Grid></PointRecord>
  </FieldBook></JOBFile>`;
  assert.deepEqual(parseJobXML(x).points.map((p) => [p.n, p.e]), [[100, 200]]);
});

test('JobXML: Reductions section wins over field records', () => {
  const x = `<JOBFile><FieldBook><PointRecord><Name>7</Name><Grid><North>1</North><East>2</East></Grid></PointRecord></FieldBook>
    <Reductions><Point><Name>7</Name><Code>FINAL</Code><Grid><North>10</North><East>20</East><Elevation>3</Elevation></Grid></Point></Reductions></JOBFile>`;
  assert.deepEqual(parseJobXML(x).points, [{ name: '7', n: 10, e: 20, z: 3, desc: 'FINAL' }]);
});

test('GSI-8 and GSI-16 points with units, ids and codes', () => {
  const a = parseGSI(sample('leica_points_gsi8.gsi'));
  assert.equal(a.units, 'm');
  assert.deepEqual(a.errors, []);
  assert.deepEqual(byName(a.points)['102'], { name: '102', n: 4999.75, e: 5100.25, z: 99.5, desc: 'IPFND' });
  assert.equal(byName(a.points)['101'].desc, 'CP1');
  const b = parseGSI(sample('leica_points_gsi16.gsi'));
  const p = byName(b.points);
  assert.equal(p['101'].e, 1524.003); assert.equal(p['101'].z, 30.48);
  assert.equal(p['A2'].e, 1534.003); assert.equal(p['A2'].z, '');
});

test('GSI digital level: readings become a level book that closes', () => {
  const { level, units } = parseGSI(sample('leica_level_dna.gsi'));
  assert.equal(units, 'm');
  assert.equal(level.kind, 'loop');
  assert.equal(level.startElev, 100);
  near(level.length, 1.2, 1e-9); // 0.3 + 0.31 + 0.29 + 0.3 m, intermediate sight left out
  assert.deepEqual(level.rows.map((r) => [r.sta, r.bs, r.fs, r.is]), [
    ['BM1', '1.5', '', ''], ['TP1', '1.4', '1.2', ''], ['SHOT', '', '', '1.1'], ['BM1', '', '1.7', ''],
  ]);
  const res = computeLevel({ kind: 'loop', startElev: '100', endElev: '', rows: level.rows, units: 'm', order: 'third', adjust: 'setups' });
  near(res.misclosure, 0, 1e-9);
});

test('readCollectorFile gives one shape for every format', () => {
  for (const f of ['carlson_sample.rw5', 'trimble_sample.jxl', 'leica_points_gsi8.gsi', 'points_penzd_header.csv']) {
    const r = readCollectorFile(sample(f), f);
    assert.ok(Array.isArray(r.points) && r.points.length >= 2, f);
    assert.ok(Array.isArray(r.errors), f);
  }
  const csv = readCollectorFile('1,2,3', 'x.csv', { order: 'PEN', header: false });
  assert.deepEqual(csv.points[0], { name: '1', n: 3, e: 2, z: '', desc: '' });
});

test('unit scale: same units and foot-to-foot files are left alone', () => {
  assert.equal(unitScale('ft', 'ft'), 1);
  assert.equal(unitScale('usft', 'ft', 'ft'), 1);
  assert.equal(unitScale('m', 'm'), 1);
  near(unitScale('ft', 'm'), 0.3048, 1e-12);
  near(unitScale('m', 'ft', 'ft'), 1 / 0.3048, 1e-12);
  assert.equal(unitScale(null, 'ft'), 1);
});

test('import screen builds traverse and level records the tools can run', async () => {
  const { traverseRecord, levelRecord } = await import('../js/import-view.js');
  const { newTraverse, newLevel } = await import('../js/store.js');
  const ctx = { newTraverse, newLevel };
  const r = parseRW5(sample('carlson_sample.rw5'));
  const t = traverseRecord(ctx, r.traverse, r.points);
  assert.equal(t.name, 'Imported loop from 1');
  assert.equal(t.bsDir, '90.0000');
  assert.deepEqual(t.rows.map((x) => x.angle), ['270.0000', '270.0000', '270.0000', '270.0000']);
  near(computeTraverse(t).linear, 0, 1e-9);
  // A meters level file into a feet job
  const g = parseGSI(sample('leica_level_dna.gsi'));
  const k = unitScale('m', 'ft', 'usft');
  const l = levelRecord(ctx, g.level, k);
  assert.equal(l.startElev, '328.0833');
  assert.equal(l.length, '3.9');
  const res = computeLevel({ ...l, units: 'ft' });
  near(res.misclosure, 0, 1e-3);
});
