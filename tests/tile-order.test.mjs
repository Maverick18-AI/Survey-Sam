import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orderTiles, moveTile, isDefaultOrder } from '../js/tile-order.js';

const D = ['trav', 'lev', 'sew', 'cogo', 'curves'];

test('no saved order gives the default', () => {
  assert.deepEqual(orderTiles(D, undefined), D);
  assert.deepEqual(orderTiles(D, []), D);
});

test('saved order is kept', () => {
  const s = ['cogo', 'trav', 'curves', 'sew', 'lev'];
  assert.deepEqual(orderTiles(D, s), s);
});

test('a tool added later shows up next to its default neighbour', () => {
  const saved = ['cogo', 'trav', 'lev', 'sew'];
  assert.deepEqual(orderTiles(D, saved), ['cogo', 'curves', 'trav', 'lev', 'sew']);
  // new first tool goes first
  assert.deepEqual(orderTiles(['new', ...D], D.slice().reverse()), ['new', ...D.slice().reverse()]);
});

test('removed tools and duplicates are dropped', () => {
  assert.deepEqual(orderTiles(D, ['gone', 'lev', 'lev', 'trav', 'sew', 'cogo', 'curves']), ['lev', 'trav', 'sew', 'cogo', 'curves']);
});

test('moveTile moves one place and stops at the ends', () => {
  assert.deepEqual(moveTile(D, 'lev', -1), ['lev', 'trav', 'sew', 'cogo', 'curves']);
  assert.deepEqual(moveTile(D, 'lev', 1), ['trav', 'sew', 'lev', 'cogo', 'curves']);
  assert.deepEqual(moveTile(D, 'trav', -1), D);
  assert.deepEqual(moveTile(D, 'curves', 1), D);
  assert.deepEqual(moveTile(D, 'nope', 1), D);
});

test('isDefaultOrder', () => {
  assert.ok(isDefaultOrder([...D], D));
  assert.ok(!isDefaultOrder(moveTile(D, 'lev', 1), D));
});
