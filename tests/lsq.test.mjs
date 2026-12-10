import test from 'node:test';
import assert from 'node:assert/strict';
import { leastSquaresTraverse } from '../js/lsq.js';
import { computeTraverse } from '../js/traverse.js';
import { exampleJob } from '../js/store.js';
import { inverse } from '../js/cogo.js';

const close = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `expected ${b}, got ${a}`);

test('perfect measurements give back the true figure with zero residuals', () => {
  // A 300 x 400 rectangle walked clockwise as bearings, closed loop
  const t = { kind: 'loop', method: 'directions', startN: '1000', startE: '1000', rows: [
    { to: '2', dir: 'N0.0000E', dist: '300' }, { to: '3', dir: 'N90.0000E', dist: '400' },
    { to: '4', dir: 'S0.0000E', dist: '300' }, { to: '1', dir: 'S90.0000W', dist: '400' }] };
  const r = leastSquaresTraverse(t, { units: 'ft' });
  close(r.points[2].n, 1300, 1e-9); close(r.points[2].e, 1400, 1e-9);
  r.observations.forEach((o) => close(o.residual, 0, 1e-7));
  assert.equal(r.dof, 2);
  close(r.area, 120000, 1e-6);
});

test('interior angles: residuals share out the angular misclosure and the first bearing is held', () => {
  const t = exampleJob().traverses[0];
  const r = leastSquaresTraverse(t, { units: 'ft' });
  const c = computeTraverse(t);
  const angleSum = r.observations.filter((o) => o.type === 'angle').reduce((s, o) => s + o.residual, 0);
  close(Math.abs(angleSum), Math.abs(c.angular.misclosure * 3600), 1e-6);  // 8.0" in all
  assert.equal(r.dof, 3);
  assert.ok(r.heldBearing);
  close(inverse(r.points[0], r.points[1]).az, 12 + 14 / 60 + 53 / 3600, 1e-9);  // N12°14'53"E held
  assert.ok(r.pass);
  // Close to the compass rule on a good traverse, but not the same
  r.points.forEach((p, i) => close(p.n, c.points[i].n, 0.01));
  assert.ok(r.points.some((p, i) => Math.abs(p.e - c.points[i].e) > 1e-4));
});

test('a blunder shows up as a large standardized residual and fails the chi-square test', () => {
  const t = exampleJob().traverses[0];
  t.rows[2] = { ...t.rows[2], dist: String(Number(t.rows[2].dist) + 0.5) };
  const r = leastSquaresTraverse(t, { units: 'ft' });
  assert.equal(r.pass, false);
  assert.ok(Math.max(...r.observations.map((o) => Math.abs(o.std))) > 3);
});

test('heavier weight on distances moves the misclosure into the angles', () => {
  const t = exampleJob().traverses[0];
  const tight = leastSquaresTraverse(t, { units: 'ft', sigmaDist: 0.0001, ppm: 0 });
  const loose = leastSquaresTraverse(t, { units: 'ft', sigmaDist: 0.1, ppm: 0 });
  const dres = (r) => r.observations.filter((o) => o.type === 'dist').reduce((s, o) => s + Math.abs(o.residual), 0);
  assert.ok(dres(tight) < dres(loose));
});

test('connecting traverse with angles right and a closing angle holds both ends', () => {
  const t = { kind: 'connecting', method: 'anglesRight', startN: '5000', startE: '5000', bsDir: '270.0000',
    endN: '5000.020', endE: '5600.010', closeAngle: '180.0005', closeDir: '90.0000', rows: [
      { to: '2', angle: '180.0000', dist: '200.00' }, { to: '3', angle: '180.0003', dist: '200.00' }, { to: '4', angle: '179.5958', dist: '200.01' }] };
  const r = leastSquaresTraverse(t, { units: 'ft' });
  assert.equal(r.points.length, 4);
  assert.ok(r.points[0].fixed && r.points[3].fixed);
  close(r.points[3].n, 5000.02, 1e-12);
  assert.equal(r.dof, 3 + 1 + 2 + 1 - 4);  // 3 distances, 1 start direction, 2 angles, 1 closing direction, minus 4 unknowns
  assert.ok(r.observations.some((o) => o.note === 'closing angle'));
});

test('interior angles are reported as the interior angle that was read', () => {
  const t = exampleJob().traverses[0];
  const r = leastSquaresTraverse(t, { units: 'ft' });
  const a = r.observations.find((o) => o.type === 'angle' && o.label === '5-1-2');
  close(a.measured, 100 + 58 / 60 + 15 / 3600, 1e-9);
  close(a.adjusted - a.measured, a.residual / 3600, 1e-9);
});
