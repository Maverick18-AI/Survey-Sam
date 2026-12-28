import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeLineOffsets, numberOffsets, LineOffsetError } from '../js/offset.js';
import { lineOffsetReport } from '../js/reports.js';
import { reportPDF } from '../js/sheet.js';

// 100 ft due north, climbing 2 ft (2%)
const line = { a: { n: '1000', e: '5000', z: '100' }, b: { n: '1100', e: '5000', z: '102' } };
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`);

test('right and left are square to the line, facing A to B', () => {
  const r = computeLineOffsets({ ...line, offsets: [{ dist: '10', side: 'R' }, { dist: '5', side: 'L' }] });
  assert.deepEqual(r.points.map((p) => [p.n, p.e]), [[1000, 5010], [1100, 5010], [1000, 4995], [1100, 4995]]);
  near(r.grade, 2);
  const east = computeLineOffsets({ a: { n: '0', e: '0' }, b: { n: '0', e: '50' }, offsets: [{ dist: '10', side: 'R' }] });
  near(east.points[0].n, -10); // south of a line running east
  assert.equal(east.grade, null);
});

test("an offset's own elevation ignores the slope of the line, past the ends too", () => {
  const r = computeLineOffsets({ ...line, interval: '25', extend: '10', offsets: [{ dist: '10', side: 'R', elev: 'own', z1: '98.5' }] });
  assert.deepEqual(r.points.map((p) => p.along), [-10, 0, 25, 50, 75, 100, 110]);
  assert.ok(r.points.every((p) => p.z === 98.5));
  assert.deepEqual(r.points.map((p) => p.lineZ), [null, 100, 100.5, 101, 101.5, 102, null]);
});

test('with no elevation typed the offset has none, never the one from the line', () => {
  const r = computeLineOffsets({ ...line, offsets: [{ dist: '10', side: 'R' }] });
  assert.ok(r.points.every((p) => p.z === null));
  assert.equal(numberOffsets(r.points, '1')[0].z, '');
});

test('two elevations give the offset its own grade, held past the ends', () => {
  const r = computeLineOffsets({ ...line, others: '50', extend: '10', offsets: [{ dist: '10', side: 'L', z1: '90', z2: '89' }] });
  assert.deepEqual(r.points.map((p) => p.z), [90, 90, 89.5, 89, 89]);
});

test('following the line is a choice, and holds the end elevations', () => {
  const r = computeLineOffsets({ ...line, others: '50', extend: '10', offsets: [{ dist: '10', side: 'R', elev: 'line', dz: '-0.5' }] });
  assert.deepEqual(r.points.map((p) => p.z), [99.5, 99.5, 100.5, 101.5, 101.5]);
  const flat = computeLineOffsets({ a: { n: '0', e: '0' }, b: line.b, offsets: [{ dist: '1', elev: 'line' }] });
  assert.match(flat.errors[0], /both ends/);
});

test('bad entries are named, and one bad offset does not hide the others', () => {
  assert.throws(() => computeLineOffsets({ a: line.a, b: line.a }), LineOffsetError);
  assert.throws(() => computeLineOffsets({ a: {}, b: line.b }), /both ends/);
  for (const bad of [{ interval: '0' }, { interval: '0.01' }, { extend: '-1' }, { others: '5 x' }]) assert.throws(() => computeLineOffsets({ ...line, ...bad }), LineOffsetError);
  const r = computeLineOffsets({ ...line, offsets: [{ dist: '-3' }, { dist: '' }, { dist: '10', z2: '5' }, { dist: '4', side: 'R' }] });
  assert.equal(r.errors.length, 2);
  assert.ok(r.points.length === 2 && r.points.every((p) => p.index === 3));
});

test('an interval landing on the end does not double the point', () => {
  const r = computeLineOffsets({ ...line, interval: '50', others: '0, 100 50', offsets: [{ dist: '1' }] });
  assert.deepEqual(r.points.map((p) => p.at), ['start', '', 'end']);
});

test('saved numbers skip the ones already in the job', () => {
  const r = computeLineOffsets({ ...line, offsets: [{ dist: '10', side: 'R', z1: '98' }] });
  const pts = numberOffsets(r.points, '100', ['101', '100'], 'CURB');
  assert.deepEqual(pts.map((p) => p.name), ['102', '103']);
  assert.deepEqual(pts.map((p) => p.desc), ['CURB 10 R @ START', 'CURB 10 R @ END']);
  assert.deepEqual(numberOffsets(r.points, 'OS09').map((p) => p.name), ['OS09', 'OS10']);
  assert.deepEqual(numberOffsets(r.points, 'A').map((p) => p.name), ['A1', 'A2']);
});

test('the PDF is made on letter and field book paper', () => {
  const r = computeLineOffsets({ ...line, offsets: [{ dist: '10', side: 'R', z1: '98' }] });
  for (const [paper, narrow] of [['letter', false], ['fieldbook', true]]) {
    const bytes = reportPDF(lineOffsetReport({ units: 'ft', name: 'T' }, r, ['1', '2'], { narrow }), paper, {});
    assert.equal(String.fromCharCode(...bytes.slice(0, 4)), '%PDF');
  }
});
