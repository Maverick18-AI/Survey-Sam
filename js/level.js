// Differential leveling: reduce a level book by the height of instrument method,
// check the closure, and spread any misclosure evenly over the setups.
//
// Each row is one rod reading location:
//   sta  - station or point name
//   bs   - backsight (plus sight) taken from the current setup
//   fs   - foresight (minus sight) to a turning point or the closing point
//   is   - intermediate sight (side shot) that is not part of the run
//   desc - note
// The first row is the starting benchmark and needs a backsight.
// A turning point row has a foresight and then a backsight from the next setup.

import { levelStadia } from './stadia.js';

export class LevelError extends Error {}
/** An error that only means the run isn't finished yet, not that something is wrong. */
const pending = (msg) => Object.assign(new LevelError(msg), { pending: true });

/** Turning point names (TP1, TP 2). A run whose last foresight is on one is still open. */
export const isTurningPoint = (name) => /^TP\s*\d+$/i.test(String(name ?? '').trim());

const num = (v) => {
  if (typeof v === 'number') return v;
  if (v == null || String(v).trim() === '') return NaN;
  return Number(String(v).replace(/,/g, ''));
};
const has = (v) => v != null && String(v).trim() !== '';

/**
 * Allowable misclosure by survey order, in mm times the square root of the run
 * length in km. These are the FGCS 1984 loop closure limits (Standards and
 * Specifications for Geodetic Control Networks, vertical control), which apply
 * to a run that closes on itself or on another benchmark. The smaller "section"
 * limits (3 and 4 mm for first order) are for comparing the forward and backward
 * running of the same section, which this tool does not do.
 */
export const ORDERS = {
  first1: { label: 'First order, class I', mm: 4 },
  first2: { label: 'First order, class II', mm: 5 },
  second1: { label: 'Second order, class I', mm: 6 },
  second2: { label: 'Second order, class II', mm: 8 },
  third: { label: 'Third order', mm: 12 },
  ft: { label: 'Custom (enter the constant)', mm: null },
};

/**
 * Allowable misclosure in the job's units.
 * @param {string} order key of ORDERS
 * @param {number} length run length in job units (ft or m)
 * @param {'ft'|'m'} units
 * @param {number} customK custom constant, in job units per sqrt(mile) for feet or mm per sqrt(km) for meters
 */
export function allowable(order, length, units, customK) {
  if (!(length > 0)) return NaN;
  if (order === 'ft') {
    if (!(customK > 0)) return NaN;
    return units === 'm' ? (customK / 1000) * Math.sqrt(length / 1000) : customK * Math.sqrt(length / 5280);
  }
  const o = ORDERS[order] || ORDERS.third;
  const km = units === 'm' ? length / 1000 : (length * 0.3048) / 1000;
  const metres = (o.mm / 1000) * Math.sqrt(km);
  return units === 'm' ? metres : metres / 0.3048;
}

export function computeLevel(l) {
  const startElev = num(l.startElev);
  if (!Number.isFinite(startElev)) throw pending('Enter the starting benchmark elevation.');
  // Rows with a name but no reading yet are skipped, so a half-filled book still reduces
  const rows = (l.rows || []).filter((r, i) => r && (has(r.bs) || has(r.fs) || has(r.is) || (i === 0 && has(r.sta))));
  if (rows.length < 2) throw pending('Enter at least the benchmark and one more reading.');
  if (!has(rows[0].bs)) throw pending('The first row is the benchmark and needs a backsight.');

  let hi = NaN, setups = 0, sumBS = 0, sumFS = 0;
  const out = [];
  rows.forEach((r, i) => {
    const bs = num(r.bs), fs = num(r.fs), is = num(r.is);
    const name = r.sta || `Row ${i + 1}`;
    for (const [k, v] of [['backsight', r.bs], ['foresight', r.fs], ['intermediate sight', r.is]]) {
      if (has(v) && !Number.isFinite(num(v))) throw new LevelError(`${name}: the ${k} is not a number.`);
    }
    if (has(r.is) && (has(r.fs) || has(r.bs))) throw new LevelError(`${name}: a side shot (IS) goes on its own row, without a BS or FS.`);
    let elev, kind;
    if (i === 0) {
      elev = startElev; kind = 'BM';
    } else if (has(r.fs)) {
      if (!Number.isFinite(hi)) throw new LevelError(`${name}: there is no setup yet to take a foresight from.`);
      elev = hi - fs; sumFS += fs; setups++;
      kind = has(r.bs) ? 'TP' : 'Close';
    } else if (has(r.is)) {
      if (!Number.isFinite(hi)) throw new LevelError(`${name}: there is no setup yet to take a side shot from.`);
      elev = hi - is; kind = 'IS';
    } else if (has(r.bs)) {
      throw new LevelError(`${name}: a backsight needs a foresight on the same point first.`);
    } else {
      throw new LevelError(`${name}: enter a BS, FS or IS reading.`);
    }
    const row = { sta: name, desc: r.desc || '', bs: has(r.bs) ? bs : null, fs: has(r.fs) ? fs : null, is: has(r.is) ? is : null, hi: null, elev, kind, setup: setups };
    // The raw row, for the optional stadia hairs; hidden so results stay plain data
    Object.defineProperty(row, 'src', { value: r, enumerable: false });
    if (has(r.bs)) { hi = elev + bs; sumBS += bs; row.hi = hi; }
    out.push(row);
  });

  const last = [...out].reverse().find((r) => r.fs != null);
  if (!last) throw pending('Enter a foresight to close the run.');
  // A backsight on the last turning point with no readings after it closes nothing
  if (out.at(-1).bs != null) throw pending(`${out.at(-1).sta}: the last reading has a backsight but nothing is read after it.`);

  const computedEnd = last.elev;
  const arithmetic = { sumBS, sumFS, diff: sumBS - sumFS, rise: computedEnd - startElev };
  arithmetic.ok = Math.abs(arithmetic.diff - arithmetic.rise) < 1e-9;

  // Until the run reaches a benchmark there is nothing to close on, so no
  // misclosure is worked out and no elevation is adjusted.
  const open = isTurningPoint(last.sta);
  let knownEnd = NaN;
  if (open) knownEnd = NaN;
  else if (l.kind === 'loop') knownEnd = startElev;
  else if (has(l.endElev)) knownEnd = num(l.endElev);
  const mis = Number.isFinite(knownEnd) ? computedEnd - knownEnd : NaN;

  // Optional stadia hairs give the sight lengths, their balance, and the run length
  const stadia = (l.stadia === true || l.stadia === 'on') ? levelStadia(out, { K: l.stadiaK, C: l.stadiaC, units: l.units || 'ft', order: l.order }) : null;
  let length = num(l.length), lengthSource = 'entered';
  if (!(length > 0) && stadia && stadia.complete) { length = stadia.length; lengthSource = 'stadia'; }
  const allow = Number.isFinite(mis) ? allowable(l.order || 'third', length, l.units || 'ft', num(l.customK)) : NaN;
  const pass = Number.isFinite(allow) ? Math.abs(mis) <= allow : null;

  const adjust = l.adjust !== 'none' && Number.isFinite(mis) && setups > 0;
  out.forEach((r) => {
    // Corrections build up one setup at a time. A side shot takes the same
    // correction as the turning point its instrument height came from.
    r.corr = adjust ? (-mis * r.setup) / setups : 0;
    r.adjElev = r.elev + r.corr;
  });

  return { rows: out, open, setups, arithmetic, computedEnd, knownEnd, misclosure: mis, allowable: allow, pass, length, lengthSource, adjusted: adjust, stadia };
}

/**
 * The level book as far as it can be reduced right now, for the live sheet.
 * Never throws: it carries the height of instrument down the rows and leaves a
 * blank (NaN) wherever a reading is missing or can't be read, so a half-filled
 * book still shows every HI and elevation it can. Uses the same HI method as
 * computeLevel. Returns one entry per row of l.rows, in the same order.
 */
export function levelBook(l) {
  const start = num(l.startElev);
  let hi = NaN, sumBS = 0, sumFS = 0;
  const rows = (l.rows || []).map((r, i) => {
    r = r || {};
    const bs = num(r.bs), fs = num(r.fs), is = num(r.is);
    const bad = [r.bs, r.fs, r.is].some((v) => has(v) && !Number.isFinite(num(v)));
    let elev = NaN, kind = '';
    if (i === 0) { elev = start; kind = 'BM'; }
    else if (has(r.fs)) { elev = hi - fs; kind = has(r.bs) ? 'TP' : 'FS'; if (Number.isFinite(fs)) sumFS += fs; }
    else if (has(r.is)) { elev = hi - is; kind = 'IS'; }
    else if (has(r.bs)) { elev = NaN; kind = 'TP'; }
    const row = { elev: Number.isFinite(elev) ? elev : NaN, hi: NaN, kind, bad };
    if (has(r.bs)) {
      if (Number.isFinite(bs)) sumBS += bs;
      // A new setup: its HI is known only if this point's elevation is
      hi = row.elev + bs;
      row.hi = Number.isFinite(hi) ? hi : NaN;
    }
    return row;
  });
  return { rows, sumBS, sumFS };
}
