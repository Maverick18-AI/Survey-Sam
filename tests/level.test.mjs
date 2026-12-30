import test from 'node:test';
import assert from 'node:assert/strict';
import { computeLevel, allowable } from '../js/level.js';

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `expected ${b}, got ${a}`);

// Loop: BM 100.000 -> TP1 -> TP2 -> back to BM, with a side shot. True rise is zero.
const loop = {
  kind: 'loop', startElev: '100.000', length: '1200', order: 'third', units: 'ft',
  rows: [
    { sta: 'BM-1', bs: '4.512' },
    { sta: 'TP1', fs: '2.210', bs: '3.887' },     // TP1 = 102.302
    { sta: 'MH-7 RIM', is: '1.950' },             // HI 106.189 -> 104.239
    { sta: 'TP2', fs: '5.104', bs: '1.236' },     // TP2 = 101.085
    { sta: 'BM-1', fs: '2.315' },                 // 98.770? computed below
  ],
};

test('height of instrument reduction and arithmetic check', () => {
  const r = computeLevel(loop);
  close(r.rows[0].hi, 104.512);
  close(r.rows[1].elev, 102.302);
  close(r.rows[1].hi, 106.189);
  close(r.rows[2].elev, 104.239);
  close(r.rows[3].elev, 101.085);
  close(r.rows[4].elev, 101.085 + 1.236 - 2.315);
  assert.equal(r.setups, 3);
  assert.ok(r.arithmetic.ok);
  close(r.arithmetic.diff, (4.512 + 3.887 + 1.236) - (2.210 + 5.104 + 2.315));
});

test('misclosure, allowable and setup-based adjustment', () => {
  const rows = loop.rows.slice(0, 4).concat([{ sta: 'BM-1', fs: '2.323' }]); // closes 100.006? compute
  const r = computeLevel({ ...loop, rows });
  const end = 101.085 + 1.236 - 2.323;
  close(r.misclosure, end - 100);
  // Third order: 12 mm * sqrt(km). 1200 ft = 0.36576 km
  close(r.allowable, 0.012 * Math.sqrt(0.36576) / 0.3048, 1e-12);
  // The closing point lands exactly on the benchmark after adjustment
  close(r.rows.at(-1).adjElev, 100);
  // TP1 gets 1/3 of the correction, the side shot shares it, TP2 gets 2/3
  close(r.rows[1].corr, -r.misclosure / 3);
  close(r.rows[2].corr, -r.misclosure / 3);
  close(r.rows[3].corr, (-2 * r.misclosure) / 3);
  close(r.rows[0].corr, 0);
});

test('connecting run to a second benchmark in meters', () => {
  const r = computeLevel({
    kind: 'connecting', startElev: '50.000', endElev: '51.000', units: 'm', length: '1000', order: 'second1',
    rows: [{ sta: 'BM A', bs: '1.500' }, { sta: 'TP1', fs: '0.800', bs: '1.200' }, { sta: 'BM B', fs: '0.897' }],
  });
  close(r.computedEnd, 51.003);
  close(r.misclosure, 0.003);
  close(r.allowable, 0.006);
  assert.equal(r.pass, true);
});

test('allowable for a custom feet constant', () => {
  close(allowable('ft', 5280 * 4, 'ft', 0.05), 0.1);
});

test('clear errors', () => {
  assert.throws(() => computeLevel({ startElev: '', rows: [] }), /benchmark elevation/);
  assert.throws(() => computeLevel({ startElev: 1, rows: [{ sta: 'A', fs: '1' }, { sta: 'B', fs: '1' }] }), /needs a backsight/);
  assert.throws(() => computeLevel({ startElev: 1, rows: [{ sta: 'A', bs: '1' }, { sta: 'B', is: '1', fs: '2' }] }), /own row/);
  assert.throws(() => computeLevel({ startElev: 1, rows: [{ sta: 'A', bs: '1' }, { sta: 'B', fs: 'x' }] }), /not a number/);
});

test('levelBook matches computeLevel on a full book and never throws on a partial one', async () => {
  const { levelBook } = await import('../js/level.js');
  const full = computeLevel(loop), book = levelBook(loop);
  full.rows.forEach((r, i) => {
    close(book.rows[i].elev, r.elev);
    if (r.hi != null) close(book.rows[i].hi, r.hi);
  });
  close(book.sumBS, full.arithmetic.sumBS);
  close(book.sumFS, full.arithmetic.sumFS);
  // Half-typed: TP1 has its BS but TP2 has no FS yet, and a bad reading on a later row
  const partial = { startElev: '100', rows: [{ sta: 'BM', bs: '4.5' }, { sta: 'TP1', fs: '2.2', bs: '3.0' }, { sta: 'TP2', bs: '1.0' }, { sta: 'X', is: 'abc' }, { sta: 'Y', fs: '1' }] };
  assert.throws(() => computeLevel(partial));
  const b = levelBook(partial);
  close(b.rows[0].hi, 104.5);
  close(b.rows[1].elev, 102.3);
  close(b.rows[1].hi, 105.3);
  assert.ok(Number.isNaN(b.rows[2].elev) && Number.isNaN(b.rows[2].hi));
  assert.ok(b.rows[3].bad);
  assert.ok(Number.isNaN(b.rows[4].elev));
  // No starting elevation: nothing below it can be reduced, but nothing throws
  const none = levelBook({ startElev: '', rows: [{ bs: '1' }, { fs: '2' }] });
  assert.ok(none.rows.every((r) => Number.isNaN(r.elev)));
});

test('a run whose last foresight is on a turning point is still open: no misclosure, no adjustment', () => {
  const rows = [{ sta: 'BM', bs: '4.5' }, { sta: 'TP1', fs: '2.2', bs: '3.0' }, { sta: 'TP2', fs: '1.0' }];
  const r = computeLevel({ ...loop, rows });
  assert.equal(r.open, true);
  assert.ok(Number.isNaN(r.misclosure));
  assert.equal(r.adjusted, false);
  close(r.rows[2].adjElev, 104.3);
  // Naming the last point as the benchmark closes it
  const c = computeLevel({ ...loop, rows: [...rows.slice(0, 2), { sta: 'BM', fs: '1.0' }] });
  assert.equal(c.open, false);
  close(c.misclosure, 4.3);
});

test('an unfinished run is told apart from a mistake', () => {
  const grab = (l) => { try { computeLevel(l); } catch (e) { return e; } };
  assert.equal(grab({ startElev: '1', rows: [{ sta: 'A', bs: '1' }, { sta: 'TP1' }] }).pending, true);
  assert.equal(grab({ startElev: '1', rows: [{ sta: 'A', bs: '1' }, { sta: 'TP1', fs: '1', bs: '2' }, { sta: 'TP2' }] }).pending, true);
  assert.ok(!grab({ startElev: '1', rows: [{ sta: 'A', bs: '1' }, { sta: 'TP1', fs: 'x' }] }).pending);
});
