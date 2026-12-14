import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMeasure, feetInches, computeStructure, pipeRuns } from '../js/sewer.js';

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `expected ${b}, got ${a}`);

test('measure downs in decimal and feet-inches', () => {
  close(parseMeasure('6.42'), 6.42);
  close(parseMeasure(`6'6"`), 6.5);
  close(parseMeasure(`6' 5 1/2"`), 6 + 5.5 / 12);
  close(parseMeasure('6-5'), 6 + 5 / 12);
  close(parseMeasure('6-5-1/2'), 6 + 5.5 / 12);
  close(parseMeasure('6ft 5in'), 6 + 5 / 12);
  assert.ok(Number.isNaN(parseMeasure('6-13')), '13 inches rejected');
  assert.ok(Number.isNaN(parseMeasure("2'1\"", 'm')), 'feet-inches not used for metres');
  close(parseMeasure('1.955', 'm'), 1.955);
  assert.equal(feetInches(6 + 5.125 / 12), `6' 5-1/8"`);
  assert.equal(feetInches(6.5), `6' 6"`);
});

test('structure inverts, depth and low invert', () => {
  const r = computeStructure({
    name: 'MH-7', rim: '104.24', sump: '7.10',
    pipes: [
      { dir: 'N', size: '8', material: 'PVC', md: '6.42', to: 'MH-8' },
      { dir: 'S', size: '8', material: 'PVC', md: `6'7"`, to: 'MH-6' },
      { dir: 'E', size: '6', md: 'bad' },
    ],
  });
  close(r.pipes[0].invert, 104.24 - 6.42);
  close(r.pipes[1].invert, 104.24 - (6 + 7 / 12));
  assert.equal(r.pipes[2].mdBad, true);
  close(r.depth, 7.10);
  close(r.sumpElev, 97.14);
  close(r.lowInvert, 104.24 - (6 + 7 / 12));
});

test('rim from a saved point when none is typed', () => {
  const r = computeStructure({ name: 'CB-1', rim: '', pipes: [{ md: '3.00' }] }, 'ft', 101.5);
  assert.equal(r.rimSource, 'point');
  close(r.pipes[0].invert, 98.5);
});

test('pipe runs: slope, flow direction and missing ends', () => {
  const a = computeStructure({ name: 'MH-7', rim: '104.24', pipes: [{ md: '6.42', to: 'MH-8', size: '8', material: 'PVC', length: '200' }] });
  const b = computeStructure({ name: 'MH-8', rim: '103.10', pipes: [{ md: '6.28', to: 'mh-7' }, { md: '7.00', to: 'MH-9' }] });
  const runs = pipeRuns([a, b], () => NaN);
  assert.equal(runs.length, 2);
  const r = runs[0];
  assert.equal(r.from, 'MH-7'); assert.equal(r.to, 'MH-8');
  close(r.upInv, 97.82); close(r.downInv, 96.82);
  close(r.fall, 1.0); close(r.slope, 0.005);
  assert.match(runs[1].missing, /No structure named MH-9/);
});

test('flow runs uphill-entered pipes the right way and uses point distances', () => {
  const lo = computeStructure({ name: 'A', rim: '100', pipes: [{ md: '8', to: 'B' }] }); // 92
  const hi = computeStructure({ name: 'B', rim: '101', pipes: [{ md: '7', to: 'A' }] }); // 94
  const runs = pipeRuns([lo, hi], (x, y) => (x === 'A' && y === 'B' ? 400 : NaN));
  assert.equal(runs[0].from, 'B'); assert.equal(runs[0].to, 'A');
  close(runs[0].slope, 2 / 400);
});

test('structure types put storm first and set the sheet system', async () => {
  const { STRUCTURE_TYPES, structureSystem, structureLabel, sheetSystem, migrateSewer } = await import('../js/sewer.js');
  assert.equal(STRUCTURE_TYPES[0].system, 'storm');
  const firstNonStorm = STRUCTURE_TYPES.findIndex((t) => t.system !== 'storm');
  assert.ok(STRUCTURE_TYPES.slice(firstNonStorm).every((t) => t.system !== 'storm'), 'all storm types come first');
  assert.equal(structureSystem('DMH'), 'storm');
  assert.equal(structureSystem('SAN'), 'sanitary');
  assert.equal(structureLabel('SMH'), 'Storm manhole');
  assert.equal(sheetSystem({ structures: [{ type: 'SMH' }, { type: 'CB' }] }), 'Storm');
  assert.equal(sheetSystem({ structures: [{ type: 'SAN' }, { type: 'SMH' }] }), 'Storm and sanitary');
  assert.equal(sheetSystem({ structures: [{ type: 'OT' }] }), '');
});

test('old sheets with a sheet-wide system still load', async () => {
  const { migrateSewer } = await import('../js/sewer.js');
  const storm = migrateSewer({ system: 'storm', structures: [{ type: 'MH' }, { type: 'CB' }] });
  assert.deepEqual(storm.structures.map((s) => s.type), ['SMH', 'CB']);
  assert.ok(!('system' in storm));
  assert.equal(migrateSewer({ system: 'sanitary', structures: [{ type: 'MH' }] }).structures[0].type, 'SAN');
  assert.equal(migrateSewer({ system: 'combined', structures: [{ type: 'MH' }] }).structures[0].type, 'CMH');
  assert.equal(migrateSewer({ structures: [{ type: 'MH' }] }).structures[0].type, 'SAN');
  const again = migrateSewer(storm);
  assert.deepEqual(again.structures.map((s) => s.type), ['SMH', 'CB']);
});
