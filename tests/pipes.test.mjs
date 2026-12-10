import test from 'node:test';
import assert from 'node:assert/strict';
import { MATERIALS, SHAPES, material, sizeRows, invertOffsets, inchFrac } from '../js/pipes.js';

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `expected ${b}, got ${a}`);

test('every size table is consistent: OD = ID + 2 x wall where all three are known', () => {
  for (const m of MATERIALS) {
    m.variants.forEach((_, vi) => {
      const rows = sizeRows(m, vi);
      assert.ok(rows.length > 0, `${m.key} has rows`);
      let last = 0;
      for (const r of rows) {
        assert.ok(r.nominal > last, `${m.key} sizes ascend`); last = r.nominal;
        assert.ok(Number.isFinite(r.id) && r.id > 0, `${m.key} ${r.nominal} has an ID`);
        if (Number.isFinite(r.od)) assert.ok(r.od > r.id, `${m.key} ${r.nominal} OD > ID`);
        if (Number.isFinite(r.od) && Number.isFinite(r.wall)) {
          // Published IDs round to 0.001-0.01 in; VCP IDs are derived and exact.
          close(r.od - 2 * r.wall, r.id, 0.011);
        }
        // Inside diameter stays within 20% of the nominal size (3" ductile iron is 3.46" inside)
        assert.ok(Math.abs(r.id - r.nominal) / r.nominal < 0.2, `${m.key} ${r.nominal} ID ${r.id}`);
      }
    });
  }
});

test('spot values from the standards', () => {
  const pvc = sizeRows(material('pvc'), 0).find((r) => r.nominal === 8);
  assert.deepEqual(pvc, { nominal: 8, od: 8.4, wall: 0.24, id: 7.92 });
  const rcpB = sizeRows(material('rcp'), 1).find((r) => r.nominal === 24);
  assert.deepEqual(rcpB, { nominal: 24, id: 24, wall: 3, od: 30 });
  // Wall B is ID / 12 + 1 inch
  for (const r of sizeRows(material('rcp'), 1)) close(r.wall, r.nominal / 12 + 1);
  const c900 = sizeRows(material('c900'), 0).find((r) => r.nominal === 8);
  close(c900.wall, 9.05 / 18); close(c900.id, 9.05 - 2 * 9.05 / 18);
  const dip = sizeRows(material('dip'), 0).find((r) => r.nominal === 12);
  assert.equal(dip.od, 13.2);
  const cmp = sizeRows(material('cmp'), 0).find((r) => r.nominal === 36);
  assert.equal(cmp.id, 36); assert.equal(cmp.od, null);
  assert.equal(material('nope').key, 'pvc');
});

test('offsets from top of pipe, crown and bottom to the invert', () => {
  const pvc = sizeRows(material('pvc'), 0).find((r) => r.nominal === 8);
  const o = invertOffsets(pvc, 'ft');
  close(o.crownToInvert, 7.92 / 12);
  close(o.topToInvert, (7.92 + 0.24) / 12);
  close(o.invertToBottom, 0.24 / 12);
  const rcp = sizeRows(material('rcp'), 1).find((r) => r.nominal === 24);
  close(invertOffsets(rcp, 'm').topToInvert, 27 * 0.0254);
  const cmp = invertOffsets({ nominal: 36, id: 36, od: null, wall: null });
  close(cmp.crownToInvert, 3);
  assert.ok(Number.isNaN(cmp.topToInvert));
});

test('shape tables rise below span and grow with size', () => {
  for (const s of SHAPES.filter((x) => x.rows)) {
    let last = 0;
    for (const [eq, rise, span] of s.rows) {
      assert.ok(eq > last); last = eq;
      assert.ok(rise < span, `${s.key} ${eq}`);
      // Waterway is roughly that of the equivalent round pipe
      const ratio = (rise * span) / (eq * eq);
      assert.ok(ratio > 0.8 && ratio < 1.6, `${s.key} ${eq} ratio ${ratio}`);
    }
  }
});

test('inch fractions to the nearest sixteenth', () => {
  assert.equal(inchFrac(2.25), '2-1/4"');
  assert.equal(inchFrac(1.875), '1-7/8"');
  assert.equal(inchFrac(0.5), '1/2"');
  assert.equal(inchFrac(3), '3"');
  assert.equal(inchFrac(31.3125), '31-5/16"');
  assert.equal(inchFrac(NaN), '—');
});
