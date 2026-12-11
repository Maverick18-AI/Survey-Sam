// Data collector imports: turn files from the field into points, level runs and
// traverses so nothing has to be retyped. Pure functions with no DOM, so they
// run in node tests. The screen that uses them is js/import-view.js.
//
// Formats:
//   csv    Point files (CSV, TXT, tab or space separated) in any column order:
//          PNEZD, PENZD, PNEZ, NEZ and so on.
//   rw5    Carlson SurvCE / SurvPC raw data (.rw5, also TDS .rw5). Stored
//          points, GPS grid points, and total station shots reduced to
//          coordinates. TR records also give a traverse.
//   jobxml Trimble Access JobXML (.jxl, .xml). Reduced grid points. JobXML
//          stores distances in meters, so points are converted to job units.
//   gsi    Leica GSI-8 / GSI-16 (.gsi). Points from words 81/82/83 and level
//          runs from digital level staff readings (331 BS, 332 FS, 333 IS).
//
// Sources for the record layouts: Total Open Station format notes for RW5 and
// GSI (totalopenstation.readthedocs.io), Carlson SurvPC raw data help.

import { parseAngle, norm360 } from './angles.js';

export const FT_US = 1200 / 3937;   // meters per US survey foot
export const FT_INT = 0.3048;       // meters per international foot

const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const toNum = (s) => {
  if (s == null) return NaN;
  const t = String(s).trim();
  if (!t) return NaN;
  return Number(t.replace(/,/g, ''));
};
const rad = (d) => (d * Math.PI) / 180;

// ---------- detect ----------

/** Guess the format from the file name and contents. */
export function detectFormat(text, filename = '') {
  const name = String(filename).toLowerCase();
  const head = String(text || '').slice(0, 4000);
  if (/\.(jxl)$/.test(name) || /<JOBFile\b/i.test(head)) return 'jobxml';
  if (/\.rw5$/.test(name) || /^(MO|JB|OC|SP|BK|LS|SS|TR|GPS),/m.test(head)) return 'rw5';
  if (/\.gsi$/.test(name) || /^\*?(11|41)[0-9.]{4}[+-]\S+/m.test(head.trim())) return 'gsi';
  return 'csv';
}

export const FORMAT_LABELS = {
  csv: 'Point file (CSV / TXT)',
  rw5: 'Carlson raw file (RW5)',
  jobxml: 'Trimble JobXML',
  gsi: 'Leica GSI',
};

// ---------- point files ----------

/** Column orders offered for point files. P point, N north, E east, Z elev, D desc. */
export const ORDERS = ['PNEZD', 'PENZD', 'PNEZ', 'PENZ', 'PNE', 'PEN', 'NEZD', 'ENZD', 'NEZ', 'ENZ'];

/** Split a line on the chosen delimiter, honoring double quotes. */
export function splitLine(line, delim) {
  if (delim === 'space') return line.trim().split(/\s+/);
  const sep = delim === 'tab' ? '\t' : delim === 'semicolon' ? ';' : ',';
  const cells = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { cells.push(cur); cur = ''; }
    else cur += ch;
  }
  cells.push(cur);
  return cells.map((c) => c.trim());
}

/** Pick the delimiter that splits the first lines most consistently. */
export function guessDelimiter(text) {
  const lines = String(text || '').split(/\r?\n/).filter((l) => l.trim()).slice(0, 20);
  if (!lines.length) return 'comma';
  const score = (d) => {
    const counts = lines.map((l) => splitLine(l, d).length);
    const min = Math.min(...counts);
    return min >= 3 ? min : 0;
  };
  for (const d of ['comma', 'tab', 'semicolon']) if (score(d)) return d;
  return score('space') ? 'space' : 'comma';
}

const isNumCell = (c) => c !== '' && Number.isFinite(toNum(c));

/** True when the first line looks like column names rather than a point. */
export function hasHeader(text, delim) {
  const first = String(text || '').split(/\r?\n/).find((l) => l.trim());
  if (!first) return false;
  const cells = splitLine(first, delim);
  const nums = cells.filter(isNumCell).length;
  return nums < 2;
}

const HEADER_KEYS = [
  ['P', /^(p|pt|pnt|point|pt ?#|point ?(no|num|number|id|name)?|name|id|number)$/i],
  ['N', /^(n|north|northing|y)$/i],
  ['E', /^(e|east|easting|x)$/i],
  ['Z', /^(z|elev|elevation|el|h|height|ht)$/i],
  ['D', /^(d|desc|description|code|feature|note|notes|descriptor)$/i],
];

/** Read the column order from a header row, when its names are recognizable. */
export function orderFromHeader(cells) {
  const order = cells.map((c) => {
    const k = HEADER_KEYS.find(([, re]) => re.test(String(c).trim().replace(/[._]/g, ' ')));
    return k ? k[0] : '-';
  });
  if (!order.includes('N') || !order.includes('E')) return null;
  return order.join('');
}

/**
 * Guess the column order of a point file. Northings and eastings are told apart
 * by comparing the two columns to each other only when there's no header, so a
 * guess is offered for the person to confirm in the preview.
 */
export function guessOrder(text, delim = guessDelimiter(text)) {
  const lines = String(text || '').split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return 'PNEZD';
  if (hasHeader(text, delim)) {
    const o = orderFromHeader(splitLine(lines[0], delim));
    if (o) return o;
  }
  const rows = lines.slice(hasHeader(text, delim) ? 1 : 0, 30).map((l) => splitLine(l, delim));
  if (!rows.length) return 'PNEZD';
  const width = Math.max(...rows.map((r) => r.length));
  const numericCol = (i) => rows.filter((r) => isNumCell(r[i] ?? '')).length >= rows.length * 0.8;
  const decimals = (i) => rows.some((r) => /\./.test(r[i] ?? ''));
  // A file that starts with two decimal coordinates has no point number
  // (point numbers are whole numbers; a northing almost always has decimals)
  if (numericCol(0) && decimals(0) && numericCol(1)) {
    const z = width >= 3 && numericCol(2);
    return 'NE' + (z ? 'Z' : '') + (width >= (z ? 4 : 3) ? 'D' : '');
  }
  const hasZ = width >= 4 && numericCol(3);
  const hasD = width >= (hasZ ? 5 : 4);
  return 'PNE' + (hasZ ? 'Z' : '') + (hasD ? 'D' : '');
}

/**
 * Parse a point file with an explicit layout.
 * @param {string} text
 * @param {object} opts  { order: 'PNEZD', delim: 'comma', header: bool, scale: number,
 *                        start: first number for files with no point column }
 * @returns {{ points: object[], errors: string[] }}
 */
export function parsePointFile(text, opts = {}) {
  const delim = opts.delim || guessDelimiter(text);
  const order = String(opts.order || guessOrder(text, delim)).toUpperCase();
  const header = opts.header ?? hasHeader(text, delim);
  const scale = finite(opts.scale) ? opts.scale : 1;
  const points = [], errors = [];
  let auto = Number.isInteger(opts.start) && opts.start > 0 ? opts.start : 1;
  const lines = String(text || '').split(/\r?\n/);
  let skipped = !header;
  lines.forEach((line, i) => {
    if (!line.trim()) return;
    if (!skipped) { skipped = true; return; }
    const cells = splitLine(line, delim);
    const get = (k) => { const at = order.indexOf(k); return at < 0 ? '' : (cells[at] ?? ''); };
    const n = toNum(get('N')), e = toNum(get('E'));
    if (!finite(n) || !finite(e)) { errors.push(`Line ${i + 1}: northing and easting must be numbers.`); return; }
    const zt = get('Z'), z = toNum(zt);
    // A description takes the rest of the line when D is the last column
    const dAt = order.indexOf('D');
    const desc = dAt < 0 ? '' : dAt === order.length - 1 ? cells.slice(dAt).filter((c) => c !== '').join(delim === 'space' ? ' ' : ',') : (cells[dAt] ?? '');
    const name = order.includes('P') ? get('P') : String(auto++);
    if (!name) { errors.push(`Line ${i + 1}: no point number.`); return; }
    points.push({ name, n: n * scale, e: e * scale, z: zt !== '' && finite(z) ? z * scale : '', desc });
  });
  return { points, errors };
}

// ---------- Carlson RW5 ----------

/** Split an RW5 record into its type and a map of two-letter field codes. */
function rw5Fields(line) {
  const parts = line.split(',');
  const type = parts[0].trim().toUpperCase();
  const f = {};
  for (let k = 1; k < parts.length; k++) {
    const p = parts[k];
    if (p.startsWith('--')) { f.desc = parts.slice(k).join(',').slice(2).trim(); break; }
    const m = p.trim().match(/^([A-Z]{1,2})\s*(.*)$/);
    if (!m) continue;
    // "N 5000.000" and "E 5000.000" have a one-letter code
    f[m[1]] = m[2].trim();
  }
  return { type, f };
}

/**
 * Read a Carlson RW5 raw file.
 * Points come from SP (stored), GS (GPS reduced to grid) and from SS / TR /
 * FD shots reduced from the occupied point, backsight and line of sight. Units
 * are the file's own, given by the MO record (UN0 feet, UN1 meters, UN2 US feet).
 * A shot to a point already stored by an SP or GS record is reported in
 * checks (computed minus stored) and doesn't replace it.
 * @returns {{ points, traverse, units, shots, gps, checks, notes, errors }}
 */
export function parseRW5(text) {
  const known = new Map();   // name -> point, for reductions
  const points = new Map();  // name -> point, in file order, last wins
  const errors = [];
  const notes = [];
  let units = null;
  let occ = null, bsAz = NaN, bc = 0, bp = '', hi = NaN, hr = 0; // HI is per setup; HR carries over
  let shots = 0, gps = 0;
  const trav = [];           // { from, bs, to, angle, dist, bsAz }

  const stored = new Set();  // names from SP / GS records, which shots don't overwrite
  const checks = [];         // shots to a stored point: { name, dN, dE, dZ }
  const put = (p) => { known.set(p.name, p); points.set(p.name, p); };

  String(text || '').split(/\r?\n/).forEach((raw, i) => {
    let line = raw.trim();
    if (!line) return;
    // GS records are often written as comment lines: --GS,PN10,N ...
    if (/^--\s*GS,/i.test(line)) line = line.replace(/^--\s*/, '');
    if (line.startsWith('--')) { notes.push(line.slice(2).trim()); return; }
    const { type, f } = rw5Fields(line);
    switch (type) {
      case 'MO': units = f.UN === '1' ? 'm' : f.UN === '2' ? 'usft' : f.UN === '0' ? 'ft' : units; break;
      case 'SP': case 'GS': {
        const name = f.PN, n = toNum(f.N), e = toNum(f.E), z = toNum(f.EL);
        if (!name || !finite(n) || !finite(e)) { errors.push(`Line ${i + 1}: ${type} record without a point and coordinates.`); break; }
        put({ name, n, e, z: finite(z) ? z : '', desc: f.desc || '' });
        stored.add(name);
        if (type === 'GS') gps++;
        break;
      }
      case 'GPS': break; // latitude and longitude only; the GS line carries the grid point
      case 'OC': {
        const name = f.OP || f.PN, n = toNum(f.N), e = toNum(f.E), z = toNum(f.EL);
        if (finite(n) && finite(e)) known.set(name, { name, n, e, z: finite(z) ? z : '', desc: f.desc || '' });
        occ = name; bsAz = NaN; bc = 0; bp = ''; hi = NaN;
        break;
      }
      case 'BK': {
        occ = f.OP || occ; bp = f.BP || '';
        bc = finite(parseAngle(f.BC)) ? parseAngle(f.BC) : 0;
        bsAz = parseAngle(f.BS);
        if (!finite(bsAz) && bp && known.has(bp) && known.has(occ)) {
          const a = known.get(occ), b = known.get(bp);
          bsAz = norm360((Math.atan2(b.e - a.e, b.n - a.n) * 180) / Math.PI);
        }
        break;
      }
      case 'LS': if (f.HI != null) hi = toNum(f.HI); if (f.HR != null) hr = toNum(f.HR) || 0; break;
      case 'SS': case 'TR': case 'FD': {
        const from = f.OP || occ, to = f.FP;
        if (!to) break;
        const o = known.get(from);
        // Horizontal direction
        let az = NaN, angleRight = NaN;
        if (f.AZ != null) az = parseAngle(f.AZ);
        else if (f.AR != null) { angleRight = norm360(parseAngle(f.AR) - bc); az = norm360(bsAz + angleRight); }
        else if (f.AL != null) { angleRight = norm360(360 - parseAngle(f.AL) + bc); az = norm360(bsAz + angleRight); }
        else if (f.DR != null) az = norm360(bsAz + 180 + parseAngle(f.DR));
        else if (f.DL != null) az = norm360(bsAz + 180 - parseAngle(f.DL));
        // Vertical and distance
        let zen = f.ZE != null ? parseAngle(f.ZE) : f.VA != null ? 90 - parseAngle(f.VA) : NaN;
        const sd = toNum(f.SD);
        let hd = toNum(f.HD), dz = NaN;
        if (finite(sd)) {
          if (!finite(zen)) zen = 90;
          hd = sd * Math.sin(rad(zen));
          dz = sd * Math.cos(rad(zen));
        } else if (f.CE != null) dz = toNum(f.CE);
        if (!finite(hd)) { errors.push(`Line ${i + 1}: shot to ${to} has no distance.`); break; }
        if (type === 'TR' && finite(angleRight)) trav.push({ from, bs: bp, to, angle: angleRight, dist: hd, bsAz });
        if (!o || !finite(az)) { errors.push(`Line ${i + 1}: shot to ${to} can't be reduced (occupied point or backsight unknown).`); break; }
        const n = o.n + hd * Math.cos(rad(az)), e = o.e + hd * Math.sin(rad(az));
        // No elevation without an instrument height for this setup
        const z = o.z !== '' && finite(dz) && finite(hi) ? o.z + hi + dz - hr : '';
        shots++;
        // A shot to a stored point is a check on it, not a new value for it
        if (stored.has(to)) {
          const s = points.get(to);
          checks.push({ name: to, from, dN: n - s.n, dE: e - s.e, dZ: z !== '' && s.z !== '' ? z - s.z : NaN });
          break;
        }
        put({ name: to, n, e, z, desc: f.desc || '' });
        break;
      }
      default: break;
    }
  });

  const traverse = rw5Traverse(trav);
  if (traverse) traverse.endKnown = stored.has(traverse.rows[traverse.rows.length - 1].to);
  return { points: [...points.values()], traverse, units, shots, gps, checks, notes, errors };
}

/**
 * Turn a chain of TR shots into an angles-right traverse: each setup's
 * foresight becomes the next setup, and its backsight is the setup before.
 * Returns null when the shots don't form a chain.
 */
function rw5Traverse(tr) {
  if (!tr.length) return null;
  // Keep the last shot from each setup (a re-shoot replaces the first)
  const bySetup = [];
  for (const s of tr) {
    const k = bySetup.findIndex((x) => x.from === s.from);
    if (k >= 0) bySetup[k] = s; else bySetup.push(s);
  }
  const chain = [bySetup[0]];
  for (let k = 1; k < bySetup.length; k++) {
    const prev = chain[chain.length - 1], s = bySetup[k];
    if (s.from !== prev.to) break;
    chain.push(s);
  }
  const first = chain[0], last = chain[chain.length - 1];
  return {
    start: first.from,
    backsight: first.bs,
    bsAz: first.bsAz,
    kind: last.to === first.from ? 'loop' : 'connecting',
    rows: chain.map((s) => ({ to: s.to, angle: s.angle, dist: s.dist })),
  };
}

// ---------- Trimble JobXML ----------

const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? m[1].trim() : '';
};
const blocks = (xml, name) => [...xml.matchAll(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, 'gi'))].map((m) => m[1]);
const unxml = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/**
 * Read a Trimble JobXML file. Uses the Reductions section when the file has
 * one (every point reduced to grid by Trimble Access), else the grid values on
 * each PointRecord. Coordinates in JobXML are meters.
 * @returns {{ points, displayUnits, errors }}  points in meters
 */
export function parseJobXML(text) {
  const xml = String(text || '');
  const errors = [];
  const env = tag(xml, 'Environment') || xml;
  const du = tag(env, 'DistanceUnits');
  const displayUnits = /USSurvey/i.test(du) ? 'usft' : /Feet|Foot/i.test(du) ? 'ft' : du ? 'm' : null;
  const points = new Map();
  const grid = (b) => {
    const g = tag(b, 'Grid') || tag(b, 'ComputedGrid');
    if (!g) return null;
    const n = toNum(tag(g, 'North')), e = toNum(tag(g, 'East')), z = toNum(tag(g, 'Elevation'));
    return finite(n) && finite(e) ? { n, e, z: finite(z) ? z : '' } : null;
  };
  const red = tag(xml, 'Reductions');
  const source = red ? blocks(red, 'Point') : blocks(xml, 'PointRecord');
  for (const b of source) {
    if (/<Deleted>\s*true\s*<\/Deleted>/i.test(b)) continue;
    // A check shot to a point doesn't replace the point (Trimble Access "Check" class)
    if (/<Classification>\s*Check\s*<\/Classification>/i.test(b) && points.has(unxml(tag(b, 'Name')))) continue;
    const name = unxml(tag(b, 'Name'));
    const g = grid(b);
    if (!name || !g) continue;
    points.set(name, { name, ...g, desc: unxml(tag(b, 'Code') || tag(b, 'Description1') || '') });
  }
  if (!points.size) errors.push('No grid points found in this JobXML file.');
  return { points: [...points.values()], displayUnits, errors };
}

// ---------- Leica GSI ----------

/** Value of one GSI word, in the word's own unit. Angles come back in degrees. */
function gsiValue(word) {
  const unit = word[5];
  const sign = word[6] === '-' ? -1 : 1;
  const data = word.slice(7).trim();
  if (!/^\d+$/.test(data)) return { text: data.replace(/^0+(?=.)/, ''), unit };
  const raw = Number(data);
  const v = (() => {
    switch (unit) {
      case '0': case '1': return raw / 1e3;
      case '6': case '7': return raw / 1e4;
      case '8': return raw / 1e5;
      case '2': return ((raw / 1e5) * 360) / 400;
      case '3': return raw / 1e5;
      case '4': return parseAngle((raw / 1e5).toFixed(5));
      case '5': return ((raw / 1e4) * 360) / 6400;
      default: return raw / 1e3;
    }
  })();
  return { num: sign * v, text: data.replace(/^0+(?=.)/, ''), unit };
}

/**
 * Read a Leica GSI-8 or GSI-16 file.
 * Points: any line with 81/82/83 target coordinates. Level runs: lines from a
 * digital level with 331 (backsight), 332 (foresight) or 333 (intermediate)
 * staff readings, put together in the BS/FS book order the Level run tool uses,
 * with the run length from the 32 sight distances.
 * @returns {{ points, level, units, errors }}
 */
export function parseGSI(text) {
  const points = new Map(), errors = [];
  const readings = []; // { sta, kind: 'bs'|'fs'|'is'|'bm', v, dist }
  let units = null;
  String(text || '').split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim().replace(/^\*/, '');
    if (!line) return;
    const wide = raw.trim().startsWith('*');
    const words = wide ? line.match(/.{1,24}/g) : line.split(/\s+/);
    const w = {};
    for (let word of words || []) {
      word = word.trim();
      if (word.length < 8) continue;
      // Two-digit word indexes (11, 81...) except the three-digit level ones (331...)
      const wi = /^(33\d|37\d|39\d|5[3-9]\d)$/.test(word.slice(0, 3)) ? word.slice(0, 3) : word.slice(0, 2);
      const v = gsiValue(word);
      w[wi] = v;
      if (!units && /^(8[1-8]|3[1-3]|33[0-6])$/.test(wi)) units = /[17]/.test(v.unit) ? 'ft' : 'm';
    }
    const id = w['11']?.text || w['11']?.num?.toString();
    if (w['81'] || w['82']) {
      const e = w['81']?.num, n = w['82']?.num, z = w['83']?.num;
      if (finite(n) && finite(e) && id) points.set(id, { name: id, n, e, z: finite(z) ? z : '', desc: w['71']?.text || '' });
      else if (!w['331'] && !w['332']) errors.push(`Line ${i + 1}: point without both easting and northing.`);
    }
    const dist = w['32']?.num;
    if (w['331']) readings.push({ sta: id, kind: 'bs', v: w['331'].num, dist });
    else if (w['332']) readings.push({ sta: id, kind: 'fs', v: w['332'].num, dist });
    else if (w['333']) readings.push({ sta: id, kind: 'is', v: w['333'].num, dist });
    // A benchmark elevation entered on the level (83 with no staff reading)
    if (w['83'] && !w['81'] && !w['82'] && !w['331'] && !w['332'] && !w['333'] && id) {
      readings.push({ sta: id, kind: 'bm', v: w['83'].num });
    }
  });
  return { points: [...points.values()], level: gsiLevel(readings), units, errors };
}

/** Build level book rows from GSI staff readings. */
function gsiLevel(readings) {
  const sights = readings.filter((r) => r.kind !== 'bm');
  if (!sights.some((r) => r.kind === 'bs') || !sights.some((r) => r.kind === 'fs')) return null;
  const startElev = readings.find((r) => r.kind === 'bm')?.v;
  const rows = [];
  const s = (v) => (finite(v) ? +v.toFixed(5) + '' : '');
  for (const r of sights) {
    const last = rows[rows.length - 1];
    if (r.kind === 'bs') {
      // A backsight on the point just foresighted is the next setup on a turning point
      if (last && last.sta === (r.sta || '') && last.fs !== '' && last.bs === '') { last.bs = s(r.v); }
      else rows.push({ sta: r.sta || '', bs: s(r.v), fs: '', is: '', desc: '' });
    } else if (r.kind === 'fs') rows.push({ sta: r.sta || '', bs: '', fs: s(r.v), is: '', desc: '' });
    else rows.push({ sta: r.sta || '', bs: '', fs: '', is: s(r.v), desc: '' });
  }
  const first = rows[0]?.sta, lastSta = rows[rows.length - 1]?.sta;
  // Run length: every backsight and foresight distance, when the level recorded them all
  const runSights = sights.filter((r) => r.kind !== 'is');
  const length = runSights.every((r) => finite(r.dist)) ? runSights.reduce((t, r) => t + r.dist, 0) : '';
  return { rows, startElev: finite(startElev) ? startElev : '', length, kind: first && first === lastSta ? 'loop' : 'connecting' };
}

// ---------- units ----------

/** Meters per unit for a unit code. */
export const metersPer = (u) => (u === 'm' ? 1 : u === 'usft' ? FT_US : FT_INT);

/** Scale factor from one unit code to a job's units ('ft' or 'm'), with the foot type for the job. */
export function unitScale(from, jobUnits, jobFoot = 'usft') {
  if (!from) return 1;
  const to = jobUnits === 'm' ? 'm' : jobFoot;
  if (from === to || (from !== 'm' && to !== 'm')) return 1; // ft and usft files are read as job feet
  return metersPer(from) / metersPer(to);
}

/** Scale every coordinate of a point list. */
export const scalePoints = (pts, k) => (k === 1 ? pts : pts.map((p) => ({ ...p, n: p.n * k, e: p.e * k, z: p.z === '' ? '' : p.z * k })));

/** One call for the screen: read any supported file into a common shape. */
export function readCollectorFile(text, filename = '', opts = {}) {
  const format = opts.format || detectFormat(text, filename);
  if (format === 'rw5') { const r = parseRW5(text); return { format, ...r, fileUnits: r.units }; }
  if (format === 'jobxml') { const r = parseJobXML(text); return { format, ...r, fileUnits: 'm' }; }
  if (format === 'gsi') { const r = parseGSI(text); return { format, ...r, fileUnits: r.units }; }
  const delim = opts.delim || guessDelimiter(text);
  const header = opts.header ?? hasHeader(text, delim);
  const order = opts.order || guessOrder(text, delim);
  const r = parsePointFile(text, { delim, header, order, start: opts.start });
  return { format, ...r, delim, header, order, fileUnits: null };
}
