// The job's own Points list (js/points.js): where each point came from, filters, next number.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pointSource, sourceLabel, filterPoints, groupCounts, nextPointNumber } from '../js/points.js';

const pt = (name, desc = '', extra = {}) => ({ name, n: 1, e: 1, z: '', desc, ...extra });

test('source comes from src, or from the description on older points', () => {
  assert.equal(pointSource(pt(1, 'IP', { src: 'key' })), 'key');
  assert.equal(pointSource(pt(2, 'TRAV Boundary')), 'trav');
  assert.equal(pointSource(pt(3, 'CP NAIL')), 'tie');
  assert.equal(pointSource(pt(4, 'COGO')), 'cogo');
  assert.equal(pointSource(pt(5, 'IRON')), '');
  assert.equal(pointSource(pt(6, 'X', { src: 'bogus' })), '');
  assert.equal(sourceLabel(pt(7, 'IP', { src: 'file', from: 'Lot 14.csv' })), 'From a file · Lot 14.csv');
  assert.equal(sourceLabel(pt(8, 'IRON')), '');
});

test('filters group traverse and control ties as measured', () => {
  const pts = [pt(1, 'IP', { src: 'key' }), pt(2, 'TRAV A'), pt(3, 'CP NAIL'), pt(4, 'COGO'), pt(5, 'X', { src: 'file' }), pt(6, 'IRON')];
  assert.deepEqual(filterPoints(pts, 'measured').map((p) => p.name), [2, 3]);
  assert.deepEqual(filterPoints(pts, 'key').map((p) => p.name), [1]);
  assert.equal(filterPoints(pts, 'all').length, 6);
  assert.deepEqual(groupCounts(pts), { key: 1, measured: 2, cogo: 1, file: 1 });
});

test('next point number follows the highest whole number in use', () => {
  assert.equal(nextPointNumber([]), '1');
  assert.equal(nextPointNumber([pt('100'), pt('CP1'), pt(205), pt('12A'), pt(' 99 ')]), '206');
});
