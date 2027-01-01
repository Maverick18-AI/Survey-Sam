// Daily layout notes: what was staked out on a job each day. One page per day,
// kept on the job as job.layouts. Pure functions, no page code.
import { fixed } from './num.js';
import { uid } from './store.js';

const has = (v) => v != null && String(v).trim() !== '';
const t = (v) => String(v ?? '').trim();
const pad = (n) => String(n).padStart(2, '0');

/** One-tap names for the work, in the order a job usually goes. */
export const LAYOUT_CHIPS = ['Building corners', 'Footings', 'Column lines', 'Anchor bolts', 'Walls', 'Storm', 'Sanitary', 'Water', 'Curb', 'Roadway', 'Grade stakes', 'Control check'];

/** The lines at the top of a page: [key, label]. */
export const LAYOUT_HEAD = [['crew', 'Crew'], ['weather', 'Weather'], ['instrument', 'Instr.'], ['control', 'Control'], ['plans', 'Plans']];

/** The day on this device's clock as YYYY-MM-DD (toISOString would give tomorrow's date in the evening). */
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** A Date at noon on a YYYY-MM-DD day, so no time zone can move it to another day. */
export const dayDate = (key) => new Date(`${key}T12:00:00`);
/** The time as it's written in a field book: 7:45, 1:15. */
export const clock = (d = new Date()) => `${d.getHours() % 12 || 12}:${pad(d.getMinutes())}`;

export const newLayoutRow = () => ({ time: '', what: '', qty: '', where: '' });
export const rowUsed = (r) => has(r.what) || has(r.qty) || has(r.where);

/**
 * A blank page for a day. The crew, instrument and plans carry over from the last
 * page before it, since they rarely change. Control and weather don't: those are
 * statements about the day itself, so they are written fresh.
 */
export function newLayoutPage(date, earlier = []) {
  const last = previousPage(earlier, date);
  return {
    id: uid(), date, start: '', finish: '',
    crew: last?.crew || '', weather: '', instrument: last?.instrument || '', control: '', plans: last?.plans || '',
    rows: [newLayoutRow()], left: '', problems: '',
  };
}

/** The latest page before a day, or null. */
export const previousPage = (pages, date) => [...(pages || [])].filter((p) => p.date < date).sort((a, b) => b.date.localeCompare(a.date))[0] || null;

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
export function layoutText(job, page) {
  const L = ['DAILY FIELD NOTES (CONSTRUCTION LAYOUT)'];
  if (!job.quick) L.push(`Job: ${job.name}${job.client ? ` (${job.client})` : ''}`);
  L.push(longDay(page.date));
  if (onSiteText(page)) L.push(`On site: ${onSiteText(page)}`);
  for (const [k, label] of LAYOUT_HEAD) if (has(page[k])) L.push(`${label === 'Instr.' ? 'Instrument' : label}: ${t(page[k])}`);
  const rows = page.rows.filter(rowUsed);
  if (rows.length) {
    L.push('', 'LAID OUT');
    for (const r of rows) {
      const head = [t(r.what), t(r.qty)].filter(Boolean).join(', ');
      L.push(`- ${[head, t(r.where).replace(/\s*\n\s*/g, ', ')].filter(Boolean).join(': ')}${has(r.time) ? ` (${t(r.time)})` : ''}`);
    }
    const total = layoutTotals(page);
    if (total) L.push(`Total: ${total}`);
  }
  if (has(page.problems)) L.push('', 'PROBLEMS', t(page.problems));
  if (has(page.left)) L.push('', 'LEFT TO DO', t(page.left));
  const n = photosOn(job, page.date);
  if (n) L.push('', `Site photos that day: ${n}`);
  return L.join('\n');
}
