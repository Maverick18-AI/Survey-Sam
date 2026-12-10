import test from 'node:test';
import assert from 'node:assert/strict';
import { stadia, stadiaElevation, levelStadia, balanceLimits, StadiaError } from '../js/stadia.js';
import { computeLevel } from '../js/level.js';

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `expected ${b}, got ${a}`);

test('level sight: distance is K times the interval', () => {
  const r = stadia({ top: '5.73', bottom: '4.51', middle: '5.12' });
  close(r.intercept, 1.22);
  close(r.horizontal, 122);
  close(r.vertical, 0);
  close(r.mean, 5.12);
  assert.equal(r.midOk, true);
});

test('hairs can be entered in either order', () => {
  close(stadia({ top: '4.51', bottom: '5.73' }).horizontal, 122);
});

test('stadia constant adds to the distance', () => {
  close(stadia({ top: 2, bottom: 1, K: 100, C: 1 }).horizontal, 101);
});

test('inclined sight: textbook example', () => {
  // s = 2.46 ft, alpha = +4 deg 30 min: H = 246 cos^2 a, V = 123 sin 2a
  const a = 4.5 * Math.PI / 180;
  const r = stadia({ top: 6.00, bottom: 3.54, angle: 4.5 });
  close(r.horizontal, 246 * Math.cos(a) ** 2);
  close(r.vertical, 123 * Math.sin(2 * a));
  close(r.horizontal, 244.48, 0.01);
  close(r.vertical, 19.24, 0.01);
  close(r.slope, 246 * Math.cos(a));
  close(Math.hypot(r.horizontal, r.vertical), r.slope);
});

test('zenith angle is the same sight as 90 minus the vertical angle', () => {
  const v = stadia({ top: 6, bottom: 3.54, angle: -3.25 });
  const z = stadia({ top: 6, bottom: 3.54, angle: 93.25, angleKind: 'zenith' });
  close(v.horizontal, z.horizontal);
  close(v.vertical, z.vertical);
  assert.ok(z.vertical < 0);
});

test('middle hair check flags a misread', () => {
  const r = stadia({ top: 5.73, bottom: 4.51, middle: 5.22 });
  close(r.midDiff, 0.10);
  assert.equal(r.midOk, false);
  assert.equal(stadia({ top: 1.733, bottom: 1.511, middle: 1.624, units: 'm' }).midOk, true);
  assert.equal(stadia({ top: 1.733, bottom: 1.511, middle: 1.627, units: 'm' }).midOk, false);
});

test('bad input is refused', () => {
  assert.throws(() => stadia({ top: '', bottom: 1 }), StadiaError);
  assert.throws(() => stadia({ top: 1, bottom: 1 }), StadiaError);
  assert.throws(() => stadia({ top: 2, bottom: 1, K: 0 }), StadiaError);
  assert.throws(() => stadia({ top: 2, bottom: 1, angle: 95 }), StadiaError);
});

test('rod point elevation from a stadia shot', () => {
  const r = stadia({ top: 6.00, bottom: 3.54, middle: 4.77, angle: 4.5 });
  close(stadiaElevation(r, 100, 5.0), 100 + 5 + r.vertical - 4.77);
});

test('balance limits convert to feet', () => {
  close(balanceLimits('third', 'ft').setup, 10 / 0.3048);
  close(balanceLimits('first1', 'm').sight, 50);
  assert.equal(balanceLimits('ft', 'm').order, 'third');
});

const book = {
  kind: 'loop', startElev: '100.000', order: 'third', units: 'ft', stadia: true,
  rows: [
    { sta: 'BM-1', bs: '4.512', bT: '4.962', bB: '4.062' },                         // 90
    { sta: 'TP1', fs: '2.210', fT: '2.640', fB: '1.780', bs: '3.887', bT: '4.487', bB: '3.287' }, // 86, 120
    { sta: 'MH', is: '1.950', fT: '2.150', fB: '1.750' },                          // 40 (side shot)
    { sta: 'BM-1', fs: '9.629', fT: '10.199', fB: '9.059' },                       // 114
  ],
};

test('level run: sight lengths, balance and run length from stadia', () => {
  const r = computeLevel(book);
  const s = r.stadia;
  assert.equal(s.setups.length, 2);
  close(s.setups[0].bs, 90); close(s.setups[0].fs, 86); close(s.setups[0].diff, 4);
  close(s.setups[1].bs, 120); close(s.setups[1].fs, 114); close(s.setups[1].cum, 10);
  close(s.length, 410);
  assert.equal(r.lengthSource, 'stadia');
  close(r.length, 410);
  assert.ok(Number.isFinite(r.allowable));
  close(r.rows[2].fsStadia.dist, 40);
  assert.equal(s.midFails, 0);
  assert.equal(s.midChecked, 5);
  assert.equal(s.setups[0].setupOk, true);
});

test('level run: an entered length wins, and stadia off changes nothing', () => {
  assert.equal(computeLevel({ ...book, length: '500' }).lengthSource, 'entered');
  const off = computeLevel({ ...book, stadia: false });
  assert.equal(off.stadia, null);
  assert.ok(!Number.isFinite(off.allowable));
});

test('level run: half-entered hairs are reported, not fatal', () => {
  const b = structuredClone(book);
  b.rows[3].fB = '';
  const r = computeLevel(b);
  assert.equal(r.stadia.complete, false);
  assert.ok(r.stadia.errors[0].includes('BM-1'));
  assert.equal(r.lengthSource, 'entered');
});

test('levelStadia returns null when no hairs are entered', () => {
  assert.equal(levelStadia([{ sta: 'A', bs: 1, src: {} }]), null);
});
