// Imported files kept on their own (js/files.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeFile, uniqueName, allPoints, findPoint, searchFiles, sortedFiles } from '../js/files.js';

const pt = (name, n, e, z = '', desc = '') => ({ name, n, e, z, desc });

test('file names never clash', () => {
  const files = [{ name: 'Lot 14.csv' }, { name: 'Lot 14 (2).csv' }];
  assert.equal(uniqueName(files, 'Lot 14.csv'), 'Lot 14 (3).csv');
  assert.equal(uniqueName(files, 'lot 14.CSV'), 'lot 14 (3).CSV');
  assert.equal(uniqueName(files, 'Topo.rw5'), 'Topo.rw5');
  assert.equal(uniqueName([], ''), 'Pasted points.csv');
  assert.equal(uniqueName([{ name: 'JOB' }], 'JOB'), 'JOB (2)');
});

test('makeFile keeps the points as given, with a date and source', () => {
  const f = makeFile({ id: 'f1', name: 'TSC5.csv', source: 'share', points: [pt(101, 5000, 5000, 100.25, 'IP')], now: new Date('2026-12-15T12:00:00Z') });
  assert.deepEqual(f, { id: 'f1', name: 'TSC5.csv', added: '2026-12-15T12:00:00.000Z', source: 'share', format: 'csv', points: [{ name: '101', n: 5000, e: 5000, z: 100.25, desc: 'IP' }] });
});

test('tools find points in the Points list first, then the newest file', () => {
  const job = {
    points: [pt('1', 100, 100)],
    files: [
      { id: 'a', name: 'old.csv', added: '2026-12-01T00:00:00Z', points: [pt('1', 1, 1), pt('2', 2, 2), pt('cp5', 5, 5)] },
      { id: 'b', name: 'new.csv', added: '2026-12-10T00:00:00Z', points: [pt('2', 22, 22)] },
    ],
  };
  assert.equal(findPoint(job, '1').n, 100);
  assert.equal(findPoint(job, ' 2 ').n, 22);
  assert.equal(findPoint(job, '2').file, 'new.csv');
  assert.equal(findPoint(job, 'CP5').file, 'old.csv');
  assert.equal(findPoint(job, '9'), undefined);
  assert.equal(findPoint(job, ''), undefined);
  assert.deepEqual(allPoints(job).map((p) => [p.name, p.n]), [['1', 100], ['2', 22], ['cp5', 5]]);
  assert.deepEqual(sortedFiles(job).map((f) => f.id), ['b', 'a']);
  assert.deepEqual(allPoints({ points: [pt('7', 1, 1)] }).length, 1); // jobs from before Files
});

test('search matches file names, exact point numbers and descriptions', () => {
  const files = [
    { name: 'Main St topo.csv', points: [pt('101', 0, 0, '', 'MH RIM')] },
    { name: 'Control.txt', points: [pt('1001', 0, 0, '', 'CP REBAR')] },
  ];
  assert.deepEqual(searchFiles(files, 'main').map((f) => f.name), ['Main St topo.csv']);
  assert.deepEqual(searchFiles(files, '1001').map((f) => f.name), ['Control.txt']);
  assert.deepEqual(searchFiles(files, '100').map((f) => f.name), []);
  assert.deepEqual(searchFiles(files, 'rebar').map((f) => f.name), ['Control.txt']);
  assert.equal(searchFiles(files, ' ').length, 2);
});
