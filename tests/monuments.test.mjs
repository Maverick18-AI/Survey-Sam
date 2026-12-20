import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  newMonument, nextMonName, isMonumentCode, fitLocal, geoRefFor, nearestShots, guessZone, describe,
  calcOffset, offsetText, monumentsToCSV, monGeo, matchedPairs,
} from '../js/monuments.js';
import { toGrid } from '../js/spcs.js';
import { findPoint, allPoints } from '../js/files.js';
import { monumentsReport } from '../js/reports.js';
import { reportPDF } from '../js/sheet.js';

// A lot near Albany, NY (New York East, US survey feet): corners 1 to 4 about 300 ft apart.
const LL = { 1: [42.65260, -73.75620], 2: [42.65340, -73.75620], 3: [42.65340, -73.75510], 4: [42.65260, -73.75510] };
const DESC = { 1: 'IPF 5/8', 2: 'IRF CAP', 3: 'CMF', 4: 'PK NAIL' };
const M_PER_DEG = 111320;
const nudge = ([lat, lon], northM, eastM) => ({ lat: lat + northM / M_PER_DEG, lon: lon + eastM / (M_PER_DEG * Math.cos(lat * Math.PI / 180)) });

function makeJob({ local = false } = {}) {
  const pts = Object.entries(LL).map(([name, [lat, lon]]) => {
    const g = toGrid(3101, lat, lon, 'usft');
    // Local job: the same lot on assumed 5000/5000 coordinates, rotated 10 degrees.
    if (local) {
      const o = toGrid(3101, LL[1][0], LL[1][1], 'usft');
      const dn = g.n - o.n, de = g.e - o.e, t = 10 * Math.PI / 180;
      return { name, n: 5000 + dn * Math.cos(t) - de * Math.sin(t), e: 5000 + dn * Math.sin(t) + de * Math.cos(t), z: '100.00', desc: DESC[name] };
    }
    return { name, n: g.n, e: g.e, z: '100.00', desc: DESC[name] };
  });
  // Extra shots that are not monuments, a few feet from corner 2
  pts.push({ name: '50', n: pts[1].n + 6, e: pts[1].e + 3, z: '', desc: 'EP' }, { name: '51', n: pts[1].n - 8, e: pts[1].e, z: '', desc: 'FENCE' });
  return {
    units: 'ft', dirMode: 'bearing', coordDecimals: 3, points: [], photos: [], monuments: [], geoRef: {},
    files: [{ id: 'f1', name: 'Lot 14.csv', added: '2026-12-19T00:00:00Z', points: pts }],
  };
}
function addMon(j, name, geo, pt = '') {
  const m = Object.assign(newMonument(name), { pt });
  const id = `ph-${name}`;
  j.photos.push({ id, time: '2026-12-20T12:00:00Z', tag: pt, caption: name, geo: { ...geo, acc: 5, src: 'exif' } });
  m.photos = [id];
  j.monuments.push(m);
  return m;
}

test('monument codes are spotted in point descriptions', () => {
  for (const d of ['IPF 5/8', 'IRS', 'CMF', 'PK NAIL', 'mag nail set', 'REBAR W/CAP', 'DHF']) assert.ok(isMonumentCode(d), d);
  // Fence and building corners are not monuments.
  for (const d of ['EP', 'FENCE', 'TREE 12in', 'FENCE COR', 'BLDG COR']) assert.ok(!isMonumentCode(d), d);
});

test('next monument name counts up', () => {
  assert.equal(nextMonName([]), 'MON 1');
  assert.equal(nextMonName([{ name: 'MON 3' }, { name: 'NE cor' }]), 'MON 4');
});

test('state plane: photo 4 m off corner 2 suggests corner 2 first, monument codes flagged', () => {
  const j = makeJob();
  j.geoRef = { mode: 'spc', zone: 3101, units: 'usft' };
  const m = addMon(j, 'MON 1', nudge(LL[2], 1, -3));
  const ref = geoRefFor(j, findPoint);
  const g = monGeo(j, m);
  const c = nearestShots(allPoints(j), ref.toGrid(g.lat, g.lon), { within: 100 });
  assert.equal(c[0].p.name, '2');
  assert.ok(c[0].dist > 8 && c[0].dist < 13, `${c[0].dist}`); // about 3.2 m = 10.4 ft
  assert.ok(c[0].mon);
  assert.ok(c.some((x) => x.p.name === '50' && !x.mon));
  assert.ok(!c.some((x) => x.p.name === '3'), 'corner 3 is 300 ft away');
});

test('the zone is found from photos and the CSV', () => {
  const j = makeJob();
  addMon(j, 'MON 1', nudge(LL[1], 2, 2));
  addMon(j, 'MON 2', nudge(LL[3], -3, 1));
  const best = guessZone(j.monuments.map((m) => monGeo(j, m)), allPoints(j));
  // New Jersey and New York East are the same projection, so either is right.
  assert.ok([2900, 3101].includes(best[0].zone.code));
  assert.ok(best[0].same.length || best[0].zone.code === 3101);
  assert.equal(best[0].units, 'usft');
  assert.ok(best[0].dist < 5);
});

test('local coordinates: two matched monuments fit the rest, rotation and all', () => {
  const j = makeJob({ local: true });
  addMon(j, 'MON 1', nudge(LL[1], 1, -1), '1');
  addMon(j, 'MON 2', nudge(LL[3], -1, 1), '3');
  const pairs = matchedPairs(j, findPoint);
  assert.equal(pairs.length, 2);
  const f = fitLocal(pairs, 'ft');
  // The test turns the lot 10 degrees clockwise (complex angle -10); GPS scatter of 1 to 2 m costs a degree or two.
  assert.ok(Math.abs(f.rot + 10) < 2.5, `rotation ${f.rot}`);
  const m = addMon(j, 'MON 3', nudge(LL[4], 2, 2));
  const ref = geoRefFor(j, findPoint, { skip: m.id });
  assert.equal(ref.kind, 'fit');
  const g = monGeo(j, m);
  const c = nearestShots(allPoints(j), ref.toGrid(g.lat, g.lon), { within: 100 });
  assert.equal(c[0].p.name, '4');
  assert.ok(c[0].dist < 25, `${c[0].dist}`);
});

test('one matched monument gives a shift-only fit', () => {
  const j = makeJob();
  addMon(j, 'MON 1', { lat: LL[1][0], lon: LL[1][1] }, '1');
  const ref = geoRefFor(j, findPoint);
  assert.equal(ref.fit.n, 1);
  assert.ok(!ref.fit.rotated);
  const q = ref.toGrid(...LL[2]);
  const p2 = findPoint(j, '2');
  assert.ok(Math.hypot(q.n - p2.n, q.e - p2.e) < 3, 'grid north is near true north in NY East here');
});

test('description reads like a plat note', () => {
  const m = Object.assign(newMonument(), { status: 'found', type: 'Iron rod', size: '5/8"', cap: 'Plastic cap', capColor: 'Yellow', stamp: 'LS 12345', rel: 'below', relAmt: '0.2', cond: 'Bent' });
  assert.equal(describe(m, 'ft'), 'Found 5/8" iron rod with yellow plastic cap stamped "LS 12345", 0.2 ft below grade, bent.');
  assert.equal(describe({ ...m, status: 'set', cond: 'Good', rel: 'flush', capColor: '' }), 'Set 5/8" iron rod with plastic cap stamped "LS 12345", flush with grade.');
  assert.equal(describe({ ...m, status: 'notfound' }), 'Searched for 5/8" iron rod, not found.');
  assert.equal(describe(newMonument()), 'Found monument.');
});

test('offset from the calculated position', () => {
  const j = makeJob();
  j.points = [{ name: '201', n: 1000, e: 1000, z: '', desc: 'CALC' }, { name: '1', n: 1000.08, e: 999.94, z: '', desc: 'IPF' }];
  const m = Object.assign(newMonument(), { pt: '1', calc: '201' });
  const o = calcOffset(j, m, findPoint);
  assert.ok(Math.abs(o.dist - 0.1) < 1e-9);
  assert.equal(offsetText(o, 'ft', 'bearing'), `0.10 ft N 36°52'12" W (0.08 N, 0.06 W)`);
});

test('CSV and PDF include each monument', () => {
  const j = makeJob();
  j.name = 'Lot 14';
  j.geoRef = { mode: 'spc', zone: 3101, units: 'usft' };
  const m = addMon(j, 'NE cor', nudge(LL[2], 1, 1), '2');
  Object.assign(m, { type: 'Iron rod', size: '5/8"', held: true, notes: 'In fence line, "old" cap' });
  addMon(j, 'MON 2', nudge(LL[4], 1, 1));
  const csv = monumentsToCSV({ job: j, findPoint, units: 'ft' }).split('\n');
  assert.equal(csv.length, 3);
  assert.match(csv[1], /^NE cor,2,Found,Iron rod,"5\/8"""/);
  assert.match(csv[1], /IRF CAP/);
  assert.match(csv[1], /,Held,/);
  assert.match(csv[1], /"In fence line, ""old"" cap"/);
  const doc = monumentsReport(j, { date: new Date('2026-12-20T12:00:00') });
  assert.equal(doc.title, 'Boundary monuments');
  const text = JSON.stringify(doc);
  assert.match(text, /from the shot/);
  assert.match(text, /Found 5\/8\\" iron rod/);
  for (const paper of ['letter', 'fieldbook']) {
    const bytes = reportPDF(doc, paper);
    assert.equal(String.fromCharCode(...bytes.slice(0, 5)), '%PDF-');
  }
});
