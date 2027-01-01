// Daily field notes, one page per day: what was staked out (construction layout, kept
// as job.layouts) or what was shot (topographical, job.topos). SHEETS says how the two
// differ; everything else is shared. Pure functions, no page code.
import { fixed } from './num.js';
import { uid } from './store.js';
import { geoText } from './geo.js';

const has = (v) => v != null && String(v).trim() !== '';
const t = (v) => String(v ?? '').trim();
const pad = (n) => String(n).padStart(2, '0');

// One-tap names for the work, in the order a job usually goes
const LAYOUT_CHIPS = ['Building corners', 'Footings', 'Column lines', 'Anchor bolts', 'Walls', 'Storm', 'Sanitary', 'Water', 'Curb', 'Roadway', 'Grade stakes', 'Control check'];

const TOPO_CHIPS = ['Check shot', 'Ground shots', 'Breaklines', 'Edge of pavement', 'Curb', 'Building', 'Utilities', 'Storm', 'Sanitary', 'Trees', 'Fence', 'Water edge', 'Monument found'];

/** The day on this device's clock as YYYY-MM-DD (toISOString would give tomorrow's date in the evening). */
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** A Date at noon on a YYYY-MM-DD day, so no time zone can move it to another day. */
export const dayDate = (key) => new Date(`${key}T12:00:00`);
/** The time as it's written in a field book: 7:45, 1:15. */
export const clock = (d = new Date()) => `${d.getHours() % 12 || 12}:${pad(d.getMinutes())}`;

export const newLayoutRow = () => ({ time: '', what: '', qty: '', where: '' });
export const rowUsed = (r) => has(r.what) || has(r.qty) || has(r.where);

/**
 * A blank page for a day. The crew, instrument, plans and datum carry over from the
 * last page before it, since they rarely change. Control and weather don't: those are
 * statements about the day itself, so they are written fresh.
 */
export function newLayoutPage(date, earlier = []) {
  const last = previousPage(earlier, date);
  return {
    id: uid(), date, start: '', finish: '',
    crew: last?.crew || '', weather: '', instrument: last?.instrument || '', control: '', plans: last?.plans || '', datum: last?.datum || '',
    rows: [newLayoutRow()], left: '', problems: '',
  };
}

/** The latest page before a day, or null. */
export const previousPage = (pages, date) => [...(pages || [])].filter((p) => p.date < date).sort((a, b) => b.date.localeCompare(a.date))[0] || null;

/** Setup residuals, where they were written down: [{ on, h, v }] with h and v as read off the instrument. */
export const setupUsed = (s) => has(s.on) || has(s.h) || has(s.v);
export const usedSetups = (page) => (page.setups || []).filter(setupUsed);
/** The setups with one empty line after them to write on. */
export function growSetups(page) {
  page.setups = [...usedSetups(page), { on: '', h: '', v: '' }];
}

/** Keep one empty line at the end to write on. Returns true if it added one. */
export function growRows(page) {
  if (page.rows.length && !rowUsed(page.rows.at(-1))) return false;
  page.rows.push(newLayoutRow());
  return true;
}

/**
 * A quantity as written: "24", "24 hubs", "300 LF", "12 of 20" or "12/20 bolts"
 * (only the 12 that are done count). Returns { n, unit } or null when it isn't a count.
 */
export function parseQty(text) {
  const m = /^(\d[\d,]*(?:\.\d+)?|\.\d+)(?:\s*(?:\/|of\s)\s*\d[\d,]*(?:\.\d+)?)?\s*([a-z].*)?$/i.exec(t(text));
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ''));
  return Number.isFinite(n) ? { n, unit: t(m[2]).replace(/\.$/, '') } : null;
}

// "pt", "pts", "points" and no unit at all are the same thing; so are "hub" and "hubs".
const unitKey = (u) => {
  const k = u.toLowerCase().replace(/s$/, '');
  return !k || k === 'point' ? 'pt' : k;
};

/** The day's quantities added up by unit: "36 pts, 300 LF". Empty when nothing is counted. */
export function layoutTotals(page) {
  const sums = new Map();
  for (const r of page.rows) {
    const q = parseQty(r.qty);
    if (!q) continue;
    const k = unitKey(q.unit), s = sums.get(k) || { n: 0, unit: '' };
    s.n += q.n;
    if (q.unit.length > s.unit.length) s.unit = q.unit;
    sums.set(k, s);
  }
  return [...sums].map(([k, s]) => `${fixed(s.n, 2).replace(/\.?0+$/, '')} ${k === 'pt' ? (s.n === 1 ? 'pt' : 'pts') : s.unit}`).join(', ');
}

/**
 * Point numbers as written: "1001-1085", "1001 to 1085", "1001-85", "1090, 1200-1210".
 * "85 shots" counts shots with no numbers. Returns { ranges: [[from, to]], loose }.
 */
export function parsePoints(text) {
  const ranges = [];
  let loose = 0;
  for (const part of t(text).split(/[,;&\n]|\sand\s/i)) {
    const s = part.trim(), count = /^(\d+)\s*(?:shots?|pts?|points?)\.?$/i.exec(s);
    if (count) { loose += +count[1]; continue; }
    const m = /^(?:#|pts?\.?\s*)?(\d{1,9})(?:\s*(?:-|–|to|thru|through)\s*(\d{1,9}))?$/i.exec(s);
    if (!m) continue;
    const a = +m[1];
    let b = m[2] ? +m[2] : a;
    if (b < a && m[2].length < m[1].length) b = +(m[1].slice(0, -m[2].length) + m[2]); // 1001-85
    if (b >= a) ranges.push([a, b]);
  }
  return { ranges, loose };
}

/** Shots on a page and its highest point number. A number written on two lines counts once. */
export function topoShots(page) {
  const all = (page?.rows || []).map((r) => parsePoints(r.qty));
  let n = all.reduce((s, x) => s + x.loose, 0), top = -1;
  for (const [a, b] of all.flatMap((x) => x.ranges).sort((x, y) => x[0] - y[0])) {
    if (b > top) { n += b - Math.max(a, top + 1) + 1; top = b; }
  }
  return { n, top: top < 0 ? null : top };
}
export const topoTotals = (page) => { const { n } = topoShots(page); return n ? `${n.toLocaleString('en-US')} ${n === 1 ? 'shot' : 'shots'}` : ''; };
/** The next free point number: one past today's highest, or past the page before when today has none. */
export const nextPoint = (page, before) => { const top = topoShots(page).top ?? topoShots(before).top; return top == null ? '' : String(top + 1); };

/** The two kinds of daily page. `head` is [key, label, hint]; the first three go on the left page. */
export const SHEETS = {
  layout: {
    id: 'layout', list: 'layouts', title: 'Daily field notes (construction layout)', file: 'layout', foot: 'Construction layout',
    chips: LAYOUT_CHIPS, totals: layoutTotals,
    head: [['crew', 'Crew', ''], ['weather', 'Weather', ''], ['instrument', 'Instr.', ''], ['control', 'Control', 'Points used, check'], ['plans', 'Plans', 'Sheet, revision']],
    work: 'Laid out', qty: 'Qty', where: 'Where, offset, marks', left: 'Left to do',
  },
  topo: {
    id: 'topo', list: 'topos', title: 'Topographical daily field notes', file: 'topo', foot: 'Topographical',
    chips: TOPO_CHIPS, totals: topoTotals, next: nextPoint, gps: true,
    head: [['crew', 'Crew', ''], ['weather', 'Weather', ''], ['instrument', 'Instr.', ''], ['control', 'Control', 'Points used, check'], ['datum', 'Datum', 'Horizontal, vertical']],
    work: 'Tasks performed', setups: true, notes: true, qty: 'Point nos.', where: 'HI, rod, codes, notes', left: 'Left to get',
  },
};

/** Minutes after midnight from "7", "730", "7:30", "3:30 pm" or "15:30"; `half` is true when am or pm is unknown. */
function parseClock(text) {
  const m = /^(\d{1,2})(?::?(\d{2}))?\s*([ap])?\.?(?:m\.?)?$/i.exec(t(text));
  if (!m) return null;
  let h = +m[1];
  const min = +(m[2] || 0), ap = (m[3] || '').toLowerCase();
  if (h > 23 || min > 59 || (ap && (h < 1 || h > 12))) return null;
  if (ap) h = (h % 12) + (ap === 'p' ? 12 : 0);
  return { min: h * 60 + min, half: !ap && h >= 1 && h <= 12 };
}

/** Hours on site. 7:00 to 3:30 is 8.5: with no am or pm, the finish is the next time the clock reads that. */
export function layoutHours(start, finish) {
  const a = parseClock(start), b = parseClock(finish);
  if (!a || !b) return NaN;
  const turn = a.half && b.half ? 720 : 1440; // both on a 12-hour clock, or at least one is certain
  let d = b.min - a.min;
  if (!a.half && b.half) d = ((d % 720) + 720) % 720; // 7:00 am to 3:30
  else if (a.half && !b.half) d = ((d % 720) + 720) % 720; // 7:00 to 3:30 pm
  else if (d < 0) d += turn;
  return (d || (a.half || b.half ? 720 : 1440)) / 60;
}
export const hoursText = (page) => {
  const h = layoutHours(page.start, page.finish);
  return Number.isFinite(h) ? `${fixed(h, 2).replace(/\.?0+$/, '')} hr` : '';
};

/** Site photos taken on a day. */
export const photosOn = (job, date) => (job.photos || []).filter((ph) => ph.time && dayKey(new Date(ph.time)) === date).length;

export const longDay = (date) => dayDate(date).toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
export const shortDay = (date) => dayDate(date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

/** "On site 7:00 to 3:30 (8.5 hr)", or as much of it as is written down. */
export function onSiteText(page) {
  const h = hoursText(page);
  if (has(page.start) && has(page.finish)) return `${t(page.start)} to ${t(page.finish)}${h ? ` (${h})` : ''}`;
  return has(page.start) ? `From ${t(page.start)}` : has(page.finish) ? `Until ${t(page.finish)}` : '';
}

/** The day as plain text, to paste into an email or a message. */
export function layoutText(job, page, sheet = SHEETS.layout) {
  const L = [sheet.title.toUpperCase()];
  if (!job.quick) L.push(`Job: ${job.name}${job.client ? ` (${job.client})` : ''}`);
  L.push(longDay(page.date));
  if (onSiteText(page)) L.push(`On site: ${onSiteText(page)}`);
  for (const [k, label] of sheet.head) if (has(page[k])) L.push(`${label === 'Instr.' ? 'Instrument' : label}: ${t(page[k])}`);
  if (usedSetups(page).length) {
    L.push('', 'SETUP RESIDUALS');
    for (const s of usedSetups(page)) L.push(`- ${[t(s.on) || 'Setup', [has(s.h) ? `horiz. ${t(s.h)}` : '', has(s.v) ? `elev. ${t(s.v)}` : ''].filter(Boolean).join(', ')].filter(Boolean).join(': ')}`);
  }
  const rows = page.rows.filter(rowUsed);
  if (rows.length) {
    L.push('', sheet.work.toUpperCase());
    for (const r of rows) {
      const head = [t(r.what), t(r.qty)].filter(Boolean).join(', ');
      L.push(`- ${[head, t(r.where).replace(/\s*\n\s*/g, ', ')].filter(Boolean).join(': ')}${has(r.time) ? ` (${t(r.time)})` : ''}`);
      if (r.geo) L.push(`  Location: ${geoText(r.geo, job.units)}`);
    }
    const total = sheet.totals(page);
    if (total) L.push(`Total: ${total}`);
  }
  if (has(page.problems)) L.push('', 'PROBLEMS', t(page.problems));
  if (has(page.left)) L.push('', sheet.left.toUpperCase(), t(page.left));
  if (has(page.notes)) L.push('', 'NOTES', t(page.notes));
  const n = photosOn(job, page.date);
  if (n) L.push('', `Site photos that day: ${n}`);
  return L.join('\n');
}
