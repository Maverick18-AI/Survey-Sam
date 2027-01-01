import test from 'node:test';
import assert from 'node:assert/strict';
import { newLayoutPage, growRows, parseQty, layoutTotals, layoutHours, layoutText, dayKey, clock, photosOn, LAYOUT_HEAD } from '../js/layout.js';
import { layoutReport } from '../js/reports.js';
import { layout, PAPERS } from '../js/sheet.js';
import { newJob } from '../js/store.js';

const rows = (...q) => ({ rows: q.map((qty) => ({ qty })) });

test('the day and time come from the device clock, not UTC', () => {
  const d = new Date(2026, 11, 31, 23, 5);
  assert.equal(dayKey(d), '2026-12-31');
  assert.equal(clock(d), '11:05');
  assert.equal(clock(new Date(2026, 0, 1, 0, 7)), '12:07');
});

test('quantities are read as a surveyor writes them', () => {
  assert.deepEqual(parseQty('24'), { n: 24, unit: '' });
  assert.deepEqual(parseQty('1,250 LF'), { n: 1250, unit: 'LF' });
  assert.deepEqual(parseQty('12 of 20 bolts'), { n: 12, unit: 'bolts' });
  assert.deepEqual(parseQty('12/20'), { n: 12, unit: '' });
  for (const bad of ['', 'all', '3 1/2', '-4', null]) assert.equal(parseQty(bad), null);
});

test('totals add up by unit, and only what is done counts', () => {
  assert.equal(layoutTotals(rows('24', '12 pts', '1 point', '300 LF', '40.5 lf', 'all', '')), '37 pts, 340.5 LF');
  assert.equal(layoutTotals(rows('1 hub', '12 of 20 hubs')), '13 hubs');
  assert.equal(layoutTotals(rows('1')), '1 pt');
  assert.equal(layoutTotals(rows('100')), '100 pts');
  assert.equal(layoutTotals(rows('')), '');
});

test('hours on site across noon, midnight and mixed am/pm', () => {
  for (const [a, b, h] of [['7:00', '3:30', 8.5], ['7', '11:15', 4.25], ['7:00', '15:30', 8.5], ['7:00 am', '3:30 pm', 8.5], ['7:00 am', '3:30', 8.5],
    ['7:00', '3:30 pm', 8.5], ['10:00 pm', '4:00 am', 6], ['22:00', '4:00', 6], ['730', '1600', 8.5], ['7:00', '7:00', 12], ['12:30', '4:30', 4]]) {
    assert.equal(layoutHours(a, b), h, `${a} to ${b}`);
  }
  assert.ok(Number.isNaN(layoutHours('7:00', '')));
  assert.ok(Number.isNaN(layoutHours('early', '3:30')));
  assert.ok(Number.isNaN(layoutHours('7:75', '3:30')));
});

test('a new page carries over crew, instrument and plans from the day before it, nothing else', () => {
  const old = { ...newLayoutPage('2026-12-29'), crew: 'NA, JB', instrument: 'TS16', plans: 'C-4', control: '100, 101', weather: 'Rain', left: 'Line D' };
  const later = { ...newLayoutPage('2027-01-04'), crew: 'Other' };
  const p = newLayoutPage('2026-12-30', [later, old]);
  assert.deepEqual([p.crew, p.instrument, p.plans, p.control, p.weather, p.left], ['NA, JB', 'TS16', 'C-4', '', '', '']);
  assert.equal(growRows(p), false);
  p.rows[0].where = 'x';
  assert.equal(growRows(p), true);
  assert.equal(p.rows.length, 2);
});

const job = { ...newJob('Mill St'), client: '26-118', photos: [{ time: new Date(2026, 11, 30, 9).toISOString() }, { time: new Date(2026, 11, 29, 9).toISOString() }] };
const page = { ...newLayoutPage('2026-12-30'), start: '7:00', finish: '3:30', crew: 'NA', control: 'Set up on 100, '.repeat(12),
  rows: [{ time: '7:45', what: 'Building corners', qty: '8', where: "Bldg A, 5' offsets\nhub and tack" }, { time: '', what: '', qty: '', where: '' }], left: 'Line D\nCurb', problems: 'Grid 4 busts 0.10' };

test('the text report says what was done, and skips empty lines', () => {
  assert.equal(photosOn(job, '2026-12-30'), 1);
  const s = layoutText(job, page);
  assert.match(s, /Job: Mill St \(26-118\)/);
  assert.match(s, /On site: 7:00 to 3:30 \(8\.5 hr\)/);
  assert.match(s, /- Building corners, 8: Bldg A, 5' offsets, hub and tack \(7:45\)\nTotal: 8 pts/);
  assert.match(s, /LEFT TO DO\nLine D\nCurb/);
  assert.match(s, /Site photos that day: 1/);
  assert.doesNotMatch(s, /Weather/);
});

test('the PDF keeps every word on every paper, and stays on the page', () => {
  for (const paper of Object.keys(PAPERS)) {
    const pages = layout(layoutReport(job, page, { narrow: paper !== 'letter' }), paper, {});
    const ops = pages.flatMap((p) => p.ops);
    const words = ops.filter((o) => o.t === 'text').map((o) => o.s).join(' ');
    for (const w of ['Building corners', 'hub and tack', 'Total: 8 pts', 'Line D', 'Grid 4 busts']) assert.ok(words.includes(w), `${paper}: ${w}`);
    assert.equal(words.match(/Set up on/g).length, 12, paper);
  }
  assert.ok(layout(layoutReport(job, newLayoutPage('2026-12-30'), {}), 'letter', {}).length);
  assert.equal(LAYOUT_HEAD.length, 5);
});
