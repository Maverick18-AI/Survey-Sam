// Printable reports: each tool's results described as blocks for sheet.js.
// Pure functions with no page code, so they can be tested in Node.
//
// `narrow` is true for field book pages (4⅞ in wide). Wide tables are split
// into two narrower ones there instead of shrinking the type.
import { formatDMS, formatDirection, formatSeconds } from './angles.js';
import { ORDERS } from './level.js';
import { feetInches, structureLabel, sheetSystem } from './sewer.js';
import { tieGeometry, resolveTie, tieInverse, tieDirText } from './notes.js';
import { fixed, signed } from './num.js';
import { geoText, formatLatLon, accuracyText, sourceText, GPS_NOTE } from './geo.js';
import { formatStation, GRADE_FROM } from './grade.js';
import { formatStation as curveStation, curveOutline } from './curves.js';
import { describe, statusLabel, heldText, monGeo, monPhotos, geoRefFor, calcOffset, offsetText } from './monuments.js';
import { findPoint } from './files.js';
import { offsetTag, alongTag } from './offset.js';
import { SHEETS, rowUsed, usedSetups, hoursText, photosOn, longDay } from './layout.js';

const has = (v) => v != null && String(v).trim() !== '';
const unit = (j) => (j.units === 'm' ? 'm' : 'ft');
const dirLabel = (j) => (j.dirMode === 'azimuth' ? 'Azimuth' : 'Bearing');
const fx = (v, d = 3) => (Number.isFinite(v) ? fixed(v, d) : null);
const fxs = (v, d = 3) => (Number.isFinite(v) ? signed(v, d) : null);
const jobLine = (j) => (j.quick ? '' : `${j.name}${j.client ? ` (${j.client})` : ''}`);
const sub = (j, ...more) => [jobLine(j), ...more].filter(Boolean).join(' · ');
const today = (date) => date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

/** Write-in lines at the top of a field sheet. */
const crewFields = (date) => ({ type: 'fields', items: [['Date', today(date)], ['Crew', ''], ['Weather', ''], ['Instrument', '']] });

const precisionText = (p) => (Number.isFinite(p) ? `1:${Math.round(p).toLocaleString('en-US')}` : 'Perfect closure');
function areaText(j, a) {
  if (!Number.isFinite(a)) return '—';
  if (j.units === 'm') return `${fixed(a, 1)} m² · ${fixed(a / 10000, 4)} ha`;
  return `${fixed(a, 0)} sq ft · ${fixed(a / 43560, 4)} ac`;
}
const methodName = (m) => ({ interior: 'Interior angles', anglesRight: 'Angles right', directions: 'Bearings / azimuths' }[m] || m);

/**
 * Traverse: summary, sketch, the unadjusted courses as measured, then the
 * adjustment the traverse is set to (least squares, compass rule, or none).
 * res = { r: computeTraverse(t), raw: unadjusted and unbalanced, ls: leastSquaresTraverse(t) or null }
 */
export function traverseReport(j, t, res, { narrow = false, date = new Date() } = {}) {
  const { r, raw } = res.r ? res : { r: res, raw: null };
  const mode = t.adjust === 'lsq' && res.ls ? 'lsq' : t.adjust === 'none' ? 'none' : 'compass';
  const ls = mode === 'lsq' ? res.ls : null;
  const cd = j.coordDecimals ?? 3, u = unit(j), dl = dirLabel(j);
  const dir = (az) => formatDirection(az, j.dirMode, j.secDecimals);
  const ang = r.angular;
  const area = ls ? ls.area : r.area;
  const blocks = [crewFields(date)];
  blocks.push({ type: 'kv', items: [
    ['Type', `${r.kind === 'loop' ? 'Closed loop' : 'Connecting'}, ${methodName(t.method)}`],
    ['Adjustment', { lsq: 'Least squares', compass: 'Compass rule', none: 'None' }[mode]],
    ['Precision', precisionText(r.precision)],
    ['Angular misclosure', ang ? `${formatSeconds(ang.misclosure)} (${ang.count} angles)` : 'No check'],
    ['Linear misclosure', `${fixed(r.linear, cd)} ${u}`],
    ['Error N / E', `${signed(r.errN, cd)} / ${signed(r.errE, cd)}`],
    ['Total length', `${fixed(r.perimeter, cd)} ${u}`],
    [area != null ? 'Area' : 'Error direction', area != null ? areaText(j, area) : Number.isFinite(r.errorDir) ? dir(r.errorDir) : '—'],
  ] });
  for (const w of r.warnings || []) blocks.push({ type: 'text', text: `Warning: ${w}`, bold: true });
  if (ang && ang.measuredSum != null) blocks.push({ type: 'text', text: `Angle sum ${formatDMS(ang.measuredSum, 1)}, should be ${ang.expectedSum}°00'00" for ${ang.count} sides.`, gray: 0.35 });
  const adjPts = ls ? ls.points : r.points;
  const poly = adjPts.map((p) => [p.e, p.n]);
  if (r.kind === 'loop' && poly.length) poly.push(poly[0]);
  blocks.push({ type: 'plot', poly, pts: adjPts.map((p) => ({ x: p.e, y: p.n, label: p.name })), caption: `${mode === 'none' ? 'Unadjusted' : 'Adjusted'} traverse, not to a set scale`, height: narrow ? 170 : 230 });

  const angCol = r.method !== 'directions';
  const course = (c) => `${c.from}-${c.to}`;
  const sumRow = (cells) => ({ cells, bold: true });

  // As measured: no angle balancing, no adjustment
  if (raw) {
    const miss = `N ${signed(raw.errN, cd)}  E ${signed(raw.errE, cd)}`;
    if (!narrow) {
      blocks.push({ type: 'table', title: 'Unadjusted (as measured)', cols: [{ h: 'From' }, { h: 'To' }, ...(angCol ? [{ h: 'Angle' }] : []), { h: dl }, { h: 'Distance', align: 'r' },
        { h: 'Latitude', align: 'r' }, { h: 'Departure', align: 'r' }, { h: 'Northing', align: 'r' }, { h: 'Easting', align: 'r' }],
      rows: [...raw.courses.map((c) => ({ cells: [c.from, c.to, ...(angCol ? [c.angle != null ? formatDMS(c.angle, j.secDecimals) : ''] : []), dir(c.az), fx(c.dist, cd), fx(c.lat, cd), fx(c.dep, cd), fx(c.n, cd), fx(c.e, cd)] })),
        sumRow(['Sum', '', ...(angCol ? [''] : []), '', fx(raw.perimeter, cd), fx(raw.sumLat, cd), fx(raw.sumDep, cd), '', '']),
        { note: `Misses closing by ${miss}` }] });
    } else {
      blocks.push({ type: 'table', title: 'Unadjusted (as measured)', cols: [{ h: 'Course' }, ...(angCol ? [{ h: 'Angle' }] : []), { h: dl }, { h: 'Distance', align: 'r' }],
        rows: [...raw.courses.map((c) => ({ cells: [course(c), ...(angCol ? [c.angle != null ? formatDMS(c.angle, j.secDecimals) : ''] : []), dir(c.az), fx(c.dist, cd)] })),
          sumRow(['Sum', ...(angCol ? [''] : []), '', fx(raw.perimeter, cd)])] });
      blocks.push({ type: 'table', title: 'Unadjusted latitudes and departures', cols: [{ h: 'Course' }, { h: 'Lat', align: 'r' }, { h: 'Dep', align: 'r' }, { h: 'North', align: 'r' }, { h: 'East', align: 'r' }],
        rows: [...raw.courses.map((c) => ({ cells: [course(c), fx(c.lat, cd), fx(c.dep, cd), fx(c.n, cd), fx(c.e, cd)] })),
          sumRow(['Sum', fx(raw.sumLat, cd), fx(raw.sumDep, cd), '', '']), { note: `Misses closing by ${miss}` }] });
    }
  }

  if (mode === 'compass') {
    if (!narrow) {
      blocks.push({ type: 'table', title: 'Compass rule adjustment', cols: [
        { h: 'From' }, { h: 'To' }, ...(angCol ? [{ h: 'Bal. angle' }] : []), { h: dl }, { h: 'Distance', align: 'r' },
        { h: 'Latitude', align: 'r' }, { h: 'Departure', align: 'r' }, { h: 'Corr. lat', align: 'r' }, { h: 'Corr. dep', align: 'r' },
        { h: `Adj. ${dl.toLowerCase()}` }, { h: 'Adj. dist', align: 'r' }],
      rows: [...r.courses.map((c) => ({ cells: [c.from, c.to, ...(angCol ? [formatDMS(c.angle, j.secDecimals)] : []), dir(c.az), fx(c.dist, cd),
        fx(c.lat, cd), fx(c.dep, cd), fxs(c.corrLat, cd), fxs(c.corrDep, cd), dir(c.adjAz), fx(c.adjDist, cd)] })),
      sumRow(['Sum', '', ...(angCol ? [''] : []), '', fx(r.perimeter, cd), fx(r.sumLat, cd), fx(r.sumDep, cd), fxs(-r.errN, cd), fxs(-r.errE, cd), '', ''])] });
    } else {
      blocks.push({ type: 'table', title: 'Compass rule: balanced', cols: [{ h: 'Course' }, ...(angCol ? [{ h: 'Bal. angle' }] : []), { h: dl }, { h: 'Corr lat', align: 'r' }, { h: 'Corr dep', align: 'r' }],
        rows: [...r.courses.map((c) => ({ cells: [course(c), ...(angCol ? [formatDMS(c.angle, j.secDecimals)] : []), dir(c.az), fxs(c.corrLat, cd), fxs(c.corrDep, cd)] })),
          sumRow(['Sum', ...(angCol ? [''] : []), '', fxs(-r.errN, cd), fxs(-r.errE, cd)])] });
      blocks.push({ type: 'table', title: 'Compass rule: adjusted courses', cols: [{ h: 'Course' }, { h: `Adj. ${dl.toLowerCase()}` }, { h: 'Adj. dist', align: 'r' }],
        rows: r.courses.map((c) => ({ cells: [course(c), dir(c.adjAz), fx(c.adjDist, cd)] })) });
    }
  }

  if (ls) {
    blocks.push({ type: 'heading', text: 'Least squares adjustment' });
    blocks.push({ type: 'kv', items: [
      ['Std. error, unit weight', fixed(ls.sigma0, 2)],
      ['Degrees of freedom', String(ls.dof)],
      ['Chi-square test 95%', `${ls.pass ? 'Passes' : 'FAILS'} (${fixed(ls.vtpv, 2)})`],
      ['Range', `${fixed(ls.chiLow, 2)} to ${fixed(ls.chiHigh, 2)}`],
      ['Angle std. error', `${ls.settings.sigmaAngle}"`],
      ['Distance std. error', `${ls.settings.sigmaDist} ${u} + ${ls.settings.ppm} ppm`],
    ] });
    if (ls.heldBearing) blocks.push({ type: 'text', text: 'The first course bearing is held, since interior angles give no orientation of their own.', gray: 0.35 });
    blocks.push({ type: 'table', title: 'Adjusted courses', cols: [{ h: 'Course' }, { h: `Adj. ${dl.toLowerCase()}` }, { h: 'Adj. dist', align: 'r' }],
      rows: ls.courses.map((c) => ({ cells: [course(c), dir(c.az), fx(c.dist, cd)] })) });
    const val = (o, x) => (o.type === 'dist' ? fx(x, cd) : o.type === 'az' ? dir(x) : formatDMS(x, j.secDecimals));
    const kindName = (o) => ({ dist: 'Dist', az: narrow ? 'Dir' : dl, angle: 'Angle' }[o.type]);
    blocks.push({ type: 'table', title: 'Residuals (adjusted minus measured)', cols: [{ h: 'Measurement' }, ...(narrow ? [] : [{ h: 'Measured', align: 'r' }, { h: 'Adjusted', align: 'r' }]), { h: 'Residual', align: 'r' }, { h: 'v/sd', align: 'r' }],
      rows: ls.observations.map((o) => ({ bold: Math.abs(o.std) > 3, cells: [`${kindName(o)} ${o.label}`, ...(narrow ? [] : [val(o, o.measured), val(o, o.adjusted)]),
        o.type === 'dist' ? fxs(o.residual, cd) : `${fxs(o.residual, 1)}"`, fxs(o.std, 2)] })) });
    blocks.push({ type: 'table', title: 'Adjusted coordinates', cols: [{ h: 'Point' }, { h: 'Northing', align: 'r' }, { h: 'Easting', align: 'r' }, { h: 'Std N', align: 'r' }, { h: 'Std E', align: 'r' }],
      rows: ls.points.map((p) => ({ cells: [p.name, fx(p.n, cd), fx(p.e, cd), p.fixed ? 'held' : fx(p.sN, cd), p.fixed ? 'held' : fx(p.sE, cd)] })) });
  } else {
    blocks.push({ type: 'table', title: mode === 'none' ? 'Coordinates' : 'Adjusted coordinates', cols: [{ h: 'Point' }, { h: 'Northing', align: 'r' }, { h: 'Easting', align: 'r' }, { h: 'Description', wrap: true }],
      rows: r.points.map((p) => ({ cells: [p.name, fx(p.n, cd), fx(p.e, cd), ''] })) });
  }
  blocks.push({ type: 'notes', min: 4, fill: true });
  return { title: `Traverse: ${t.name}`, sub: sub(j, `Units ${u}`), footer: `Traverse ${t.name}`, blocks };
}

/** Level run: checks, the level book with HI reduction, and adjusted elevations. */
export function levelReport(j, l, r, { narrow = false, date = new Date() } = {}) {
  const u = unit(j), d = 3;
  const order = (ORDERS[l.order] || ORDERS.third).label;
  const blocks = [crewFields(date)];
  blocks.push({ type: 'kv', items: [
    ['Run', `${l.kind === 'loop' ? 'Closed loop' : 'BM to BM'}, ${r.setups} setups`],
    ['Length', Number.isFinite(r.length) ? `${r.lengthSource === 'stadia' ? fixed(r.length, 1) : r.length} ${u}${r.lengthSource === 'stadia' ? ', from stadia' : ''}` : 'Not given'],
    ['Misclosure', Number.isFinite(r.misclosure) ? `${signed(r.misclosure, d)} ${u}` : 'No closing elevation'],
    ['Allowable', Number.isFinite(r.allowable) ? `±${fixed(r.allowable, d)} ${u}` : '—'],
    ['Result', r.pass == null ? '—' : r.pass ? 'Within allowable' : 'OVER ALLOWABLE'],
    ['Standard', order],
    ['Sum BS / Sum FS', `${fixed(r.arithmetic.sumBS, d)} / ${fixed(r.arithmetic.sumFS, d)}`],
    ['Sum BS - Sum FS', signed(r.arithmetic.diff, d)],
    ['Arithmetic check', r.arithmetic.ok ? 'Checks' : 'DOES NOT CHECK'],
  ] });
  // The level book, laid out the way it is kept by hand: one line per rod reading,
  // a turning point's FS and BS on the same line, ruled lines left for more.
  const v = (x) => (x != null ? fixed(x, d) : '');
  const rows = r.rows.map((x) => ({ cells: [x.sta, v(x.bs), v(x.hi), v(x.fs), v(x.is), fixed(x.elev, d), signed(x.corr, d), fixed(x.adjElev, d), x.desc || ''] }));
  const check = `BS - FS = ${signed(r.arithmetic.diff, d)} ${r.arithmetic.ok ? 'checks' : 'NO CHECK'}`;
  rows.push({ bold: true, cells: ['Sum', fixed(r.arithmetic.sumBS, d), '', fixed(r.arithmetic.sumFS, d), '', '', '', '', check] });
  if (Number.isFinite(r.misclosure)) {
    rows.push({ cells: ['', '', '', '', '', '', '', '', `Misclosure ${signed(r.misclosure, d)}${Number.isFinite(r.allowable) ? ` (±${fixed(r.allowable, d)})` : ''}${r.pass == null ? '' : r.pass ? ' OK' : ' OVER'}`] });
  }
  const cols = [{ h: 'Sta.', w: 1.35 }, { h: 'BS (+)', w: 1, align: 'r' }, { h: 'H.I.', w: 1.15, align: 'r' }, { h: 'FS (-)', w: 1, align: 'r' }, { h: 'I.S.', w: 0.95, align: 'r' },
    { h: 'Elev.', w: 1.15, align: 'r' }, { h: 'Corr.', w: 0.85, align: 'r' }, { h: 'Adj. elev.', w: 1.15, align: 'r' }, { h: 'Description', w: narrow ? 2.9 : 3.2 }];
  if (narrow) {
    // Page 1 is the summary. Then each spread: readings on the left page, the
    // adjustment and descriptions on the facing right page, line for line.
    blocks.push({ type: 'notes', min: 3, fill: true });
    blocks.push({ type: 'book', cols, rows, split: 6, spread: true });
  } else {
    blocks.push({ type: 'book', cols, rows, split: 8 });
  }
  if (r.stadia) blocks.push(...levelStadiaBlocks(l, r, u));
  return { title: `Level run: ${l.name}`, sub: sub(j, `Units ${u}`), footer: `Level run ${l.name}`, blocks };
}

// The stadia hairs as read, the sight length for each, and the balance per setup
function levelStadiaBlocks(l, r, u) {
  const s = r.stadia, h = (v) => (v != null && String(v).trim() !== '' ? String(v).trim() : '');
  const dist = (p) => (p && !p.error ? fixed(p.dist, 1) + (p.midOk === false ? ' *' : '') : '');
  const hairRows = r.rows.filter((x) => x.bsStadia || x.fsStadia).map((x) => ({ cells: [
    x.sta, h(x.src?.bT), h(x.src?.bB), dist(x.bsStadia), h(x.src?.fT), h(x.src?.fB), dist(x.fsStadia) + (x.is != null && x.fsStadia ? ' IS' : '')] }));
  const K = h(l.stadiaK) || 100, C = h(l.stadiaC) || 0;
  const out = [{ type: 'table', title: `Stadia hairs (K ${K}, C ${C})`, cols: [{ h: 'Sta.' }, { h: 'BS top', align: 'r' }, { h: 'BS bot.', align: 'r' }, { h: 'BS dist', align: 'r' },
    { h: 'FS top', align: 'r' }, { h: 'FS bot.', align: 'r' }, { h: 'FS dist', align: 'r' }],
  rows: [...hairRows, ...(s.midFails ? [{ note: `* Middle hair more than ${fixed(s.tolerance, 3)} ${u} from (top + bottom) / 2` }] : [])] }];
  if (s.setups.length) {
    const lim = s.limits;
    out.push({ type: 'table', title: 'Sight balance', cols: [{ h: 'Setup' }, { h: 'BS length', align: 'r' }, { h: 'FS length', align: 'r' }, { h: 'Diff', align: 'r' }, { h: 'Running', align: 'r' }],
      rows: [...s.setups.map((x) => ({ cells: [`${x.n}. ${x.from} - ${x.to}`, Number.isFinite(x.bs) ? fixed(x.bs, 1) : '', Number.isFinite(x.fs) ? fixed(x.fs, 1) : '',
        Number.isFinite(x.diff) ? signed(x.diff, 1) + (x.setupOk === false ? ' OVER' : '') : '', Number.isFinite(x.cum) ? signed(x.cum, 1) + (x.cumOk === false ? ' OVER' : '') : ''] })),
      { cells: ['Sum', fixed(s.sumBS, 1), fixed(s.sumFS, 1), Number.isFinite(s.imbalance) ? signed(s.imbalance, 1) : '', ''], bold: true },
      { note: `Limits (FGCS 1984, ${(ORDERS[lim.order] || ORDERS.third).label.toLowerCase()}): ${fixed(lim.setup, 1)} ${u} per setup, ${fixed(lim.section, 1)} ${u} running, sights to ${fixed(lim.sight, 0)} ${u}` }] });
  }
  return out;
}


/**
 * Sewer measure down sheet: one block per structure, then the pipe runs.
 * Anything not known yet (no rim elevation, say) prints as a blank to fill in.
 */
export function sewerReport(j, x, { reduced, runs }, { narrow = false, date = new Date() } = {}) {
  const u = unit(j), d = j.units === 'm' ? 3 : 2;
  const md = (v) => (Number.isFinite(v) ? (j.units === 'ft' ? `${fixed(v, 2)} (${feetInches(v)})` : fixed(v, 3)) : null);
  const el = (v) => (Number.isFinite(v) ? fixed(v, d) : null);
  const sys = sheetSystem(x);
  const blocks = [crewFields(date)];
  blocks.push({ type: 'text', text: `Measure downs are from rim to invert in ${u}. Blank lines are left to fill in.`, gray: 0.35 });
  reduced.forEach((r, si) => {
    const st = x.structures[si] || {};
    const pipes = r.pipes.filter((p) => has(p.md) || has(p.size) || has(p.material) || has(p.to) || has(p.dir));
    const g = [
      { type: 'heading', text: `${r.name || 'Structure'}  ${structureLabel(st.type)}`.trim() },
      { type: 'fields', items: [
        ['Rim elev.', Number.isFinite(r.rim) ? `${fixed(r.rim, d)}${r.rimSource === 'point' ? ' (from point)' : ''}` : ''],
        ['MD to invert', md(r.sumpMd) ?? ''],
        ['Invert elev.', el(r.sumpElev) ?? ''],
        ['Depth', md(r.depth) ?? ''],
      ] },
    ];
    // Always leave a couple of empty pipe rows to write in
    const rows = pipes.map((p) => ({ cells: [p.dir || '', [p.size ? `${p.size}"` : '', p.material].filter(Boolean).join(' '), md(p.mdValue), el(p.invert), p.to || ''] }));
    const extra = Math.max(1, 3 - rows.length);
    for (let k = 0; k < extra; k++) rows.push({ cells: [null, null, null, null, null] });
    g.push({ type: 'table', cols: [{ h: 'Dir.' }, { h: 'Pipe' }, { h: 'Measure down', align: 'r' }, { h: 'Invert elev.', align: 'r' }, { h: 'To' }], rows });
    g.push({ type: 'fields', cols: 1, items: [['Notes', st.notes || '']] });
    blocks.push({ type: 'group', blocks: g });
  });
  if (runs.length) {
    const cols = [{ h: 'Flow' }, { h: 'Pipe' }, { h: 'Up inv.', align: 'r' }, { h: 'Down inv.', align: 'r' }, { h: 'Length', align: 'r' }, { h: 'Slope', align: 'r' }];
    const rows = [];
    for (const rn of runs) {
      const flows = Number.isFinite(rn.fall) && !rn.flat;
      rows.push({ cells: [`${rn.from} ${flows ? '→' : '–'} ${rn.to}`, [rn.size ? `${rn.size}"` : '', rn.material].filter(Boolean).join(' '),
        el(rn.upInv), el(rn.downInv), Number.isFinite(rn.length) ? fixed(rn.length, 1) : null, Number.isFinite(rn.slope) ? `${fixed(rn.slope * 100, 2)}%` : null] });
      if (rn.missing) rows.push({ note: rn.missing });
      else if (rn.flat) rows.push({ note: 'Flat: both inverts are the same.' });
    }
    blocks.push({ type: 'table', title: 'Pipe runs', cols, rows });
  }
  blocks.push({ type: 'notes', min: 3, fill: true });
  return { title: `Measure downs: ${x.name}`, sub: sub(j, sys, `Units ${u}`), footer: `Sewer ${x.name}`, blocks };
}

/**
 * Grade staking sheet: the design, each stake's cut or fill, and the lath marks.
 * r = computeGradeSheet(g, units)
 */
export function gradeReport(j, g, r, { narrow = false, date = new Date() } = {}) {
  const u = unit(j), d = u === 'm' ? 3 : 2, e = (v) => fx(v, d) ?? '';
  const sta = (row) => (Number.isFinite(row.staValue) ? formatStation(row.staValue, u) : String(row.sta || ''));
  const os = (row) => (row.offset?.dist > 0 ? `${fixed(row.offset.dist, 2).replace(/\.?0+$/, '')} ${row.offset.side || ''}`.trim() : '');
  const des = g.design || {};
  const s = r.summary;
  const blocks = [crewFields(date)];
  blocks.push({ type: 'kv', items: [
    ['Design', des.mode === 'profile' ? `Profile, ${r.legs.length ? r.legs.length + 1 : 0} points` : has(des.elev) ? `Elev. ${fixed(Number(des.elev), d)}${has(des.grade) && Number(des.grade) !== 0 ? ` at ${des.sta || '?'}, grade ${signed(Number(des.grade), 3)}%` : ', flat'}` : 'Typed per stake'],
    ['Shots', r.rod ? `Level rod readings, HI ${Number.isFinite(r.hi) ? fixed(r.hi, d) : '—'}` : 'Elevations'],
    ['Cut / fill from', GRADE_FROM[g.from]?.label || GRADE_FROM.ground.label],
    ['Stakes', `${s.stakes} (${s.cuts} cut, ${s.fills} fill, ${s.onGrade} on grade)`],
    ['Largest cut', Number.isFinite(s.maxCut) ? `${fixed(s.maxCut, d)} ${u}` : '—'],
    ['Largest fill', Number.isFinite(s.maxFill) ? `${fixed(s.maxFill, d)} ${u}` : '—'],
  ] });
  if (r.rod && (has(g.bm) || has(g.bs))) blocks.push({ type: 'text', text: `HI = benchmark ${has(g.bm) ? g.bm : '—'} + backsight ${has(g.bs) ? g.bs : '—'}${has(g.hi) ? ` (HI typed as ${g.hi})` : ''}`, gray: 0.35 });
  if (r.legs.length) {
    blocks.push({ type: 'table', title: 'Design profile', cols: [{ h: 'From' }, { h: 'Elev.', align: 'r' }, { h: 'To' }, { h: 'Elev.', align: 'r' }, { h: 'Grade', align: 'r' }],
      rows: r.legs.map((l) => ({ cells: [formatStation(l.from.sta, u), e(l.from.elev), formatStation(l.to.sta, u), e(l.to.elev), Number.isFinite(l.grade) ? `${signed(l.grade, 3)}%` : ''] })) });
  }
  const shot = r.rod ? 'Rod' : 'Shot elev.';
  const rows = r.rows.map((x) => ({ bold: false, cells: narrow
    ? [sta(x), os(x), e(x.design), r.rod ? e(x.gradeRod) : e(x.shotElev), x.error ? 'see note' : x.cfText]
    : [sta(x), os(x), String(x.to || ''), e(x.design), e(x.shot), ...(r.rod ? [e(x.shotElev), e(x.gradeRod)] : []), x.error ? 'see note' : x.cfText, String(x.note || '')] }));
  const notes = r.rows.filter((x) => x.error).map((x) => ({ note: `${sta(x) || `Row ${x.i + 1}`}: ${x.error}` }));
  for (let k = 0; k < 2; k++) rows.push({ cells: (narrow ? [0, 0, 0, 0, 0] : [0, 0, 0, 0, 0, ...(r.rod ? [0, 0] : []), 0, 0]).map(() => null) });
  blocks.push({ type: 'table', title: 'Stakes', cols: narrow
    ? [{ h: 'Station' }, { h: 'O/S' }, { h: 'Design', align: 'r' }, { h: r.rod ? 'Grade rod' : 'Ground', align: 'r' }, { h: 'Cut/fill' }]
    : [{ h: 'Station' }, { h: 'O/S' }, { h: 'To' }, { h: 'Design', align: 'r' }, { h: shot, align: 'r' }, ...(r.rod ? [{ h: 'Ground', align: 'r' }, { h: 'Grade rod', align: 'r' }] : []), { h: 'Cut/fill' }, { h: 'Note', wrap: true }],
  rows: [...rows, ...notes] });
  const marks = r.rows.filter((x) => x.lath.length).map((x) => ({ cells: [x.lath.join('  /  ')] }));
  if (marks.length) blocks.push({ type: 'table', title: 'Lath marks (top to bottom)', cols: [{ h: 'Write on the lath', wrap: true }], rows: marks });
  blocks.push({ type: 'text', text: 'C = cut (ground above grade), F = fill (ground below grade). Offset stakes give the cut or fill from the stake to grade at the design point.', gray: 0.35 });
  blocks.push({ type: 'notes', min: 3, fill: true });
  return { title: `Grade stakes: ${g.name || 'Grade sheet'}`, sub: sub(j, `Units ${u}`), footer: `Grade ${g.name || ''}`.trim(), blocks };
}

/** Control point tie sheet with a sketch of the ties. */
export function tieReport(j, cp, { narrow = false, date = new Date() } = {}) {
  const u = unit(j);
  const g = tieGeometry(cp.ties || [], cp);
  const blocks = [{ type: 'fields', items: [['Date', today(date)], ['Crew', '']] }];
  blocks.push({ type: 'kv', items: [
    ['Point', cp.name || '—'], ['Mark', cp.mark || '—'],
    ['Northing', has(cp.n) ? String(cp.n) : '—'], ['Easting', has(cp.e) ? String(cp.e) : '—'],
    ['Elevation', has(cp.z) ? String(cp.z) : '—'],
  ] });
  if (cp.location) blocks.push({ type: 'text', text: `Location: ${cp.location}` });
  if (cp.geo) blocks.push({ type: 'text', text: `Lat/long: ${geoText(cp.geo, u)}. Approximate, for finding the point only.` });
  const key = String(cp.name || '').trim().toUpperCase();
  const pics = key ? (j.photos || []).filter((ph) => ph.geo && String(ph.tag || '').trim().toUpperCase() === key) : [];
  if (pics.length) blocks.push({ type: 'text', text: `Photos: ${pics.map((ph) => `${ph.caption || ph.name || 'photo'} at ${geoText(ph.geo, u)}`).join('; ')}` });
  blocks.push({ type: 'plot', height: narrow ? 190 : 240, caption: 'Ties drawn to scale from the point; dashed = approximate direction',
    pts: [{ x: 0, y: 0, label: cp.name, mark: 'big' }, ...g.map((t) => ({ x: t.e, y: t.n, label: String(t.object || 'Object').slice(0, 24), mark: 'square' }))],
    segs: g.map((t) => ({ a: [0, 0], b: [t.e, t.n], dash: t.guessed || t.approx, label: fixed(t.distValue, 2) })) });
  const shown = (cp.ties || []).filter((t) => has(t.object) || has(t.dist) || tieInverse(cp, t));
  const resolved = shown.map((t) => resolveTie(cp, t));
  const anyCalc = resolved.some((r) => r.calc);
  const rows = shown.map((t, i) => {
    const r = resolved[i];
    const distText = Number.isFinite(r.dist) ? `${fixed(r.dist, 2)}${r.distSrc === 'computed' ? ' c' : ''}` : null;
    const cells = [String(i + 1), `${t.object || ''}${has(t.pt) ? ` (pt ${String(t.pt).trim()})` : ''}`, distText, tieDirText(t, r, j.dirMode)];
    if (anyCalc) cells.push(Number.isFinite(r.check) ? signed(r.check, 2) : '');
    return { cells };
  });
  rows.push({ cells: [String(rows.length + 1), null, null, null, ...(anyCalc ? [null] : [])] });
  const cols = [{ h: '#' }, { h: 'Object', wrap: true }, { h: `Distance (${u})`, align: 'r' }, { h: 'Direction' }];
  if (anyCalc) cols.push({ h: 'Meas - calc', align: 'r' });
  blocks.push({ type: 'table', title: 'Ties', cols, rows });
  if (anyCalc) blocks.push({ type: 'text', text: 'c = computed by inverse from coordinates. Meas - calc compares a taped distance with the inverse.', gray: 0.4 });
  if (cp.notes) blocks.push({ type: 'text', text: `Notes: ${cp.notes}` });
  blocks.push({ type: 'notes', min: 3, fill: true });
  return { title: `Control point ${cp.name || ''}`.trim(), sub: sub(j), footer: `Control ties ${cp.name || ''}`.trim(), blocks };
}

/** Field notes, oldest first, a heading per day. */
export function notesReport(j, entries, { date = new Date() } = {}) {
  const sorted = [...entries].sort((a, b) => String(a.time).localeCompare(String(b.time)));
  const blocks = [];
  let day = '', rows = null;
  for (const e of sorted) {
    const t = new Date(e.time);
    if (t.toDateString() !== day) {
      day = t.toDateString();
      rows = [];
      blocks.push({ type: 'table', title: t.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }), cols: [{ h: 'Time' }, { h: 'Note', wrap: true }], rows });
    }
    rows.push({ cells: [t.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }), `${e.tag ? `[${e.tag}] ` : ''}${String(e.text || '').trim()}${e.geo ? `\nLocation: ${geoText(e.geo, unit(j))}` : ''}`] });
  }
  if (sorted.some((e) => e.geo)) blocks.push({ type: 'text', text: GPS_NOTE, gray: 0.4 });
  if (!sorted.length) blocks.push({ type: 'text', text: 'No notes yet.', gray: 0.4 });
  blocks.push({ type: 'notes', min: 4, fill: true });
  return { title: 'Topographical daily field notes', sub: sub(j, today(date)), footer: 'Topographical daily field notes', blocks };
}

/** One day of layout or topo: who and how, the work, totals, problems and what's left. */
export function layoutReport(j, page, { narrow = false, sheet = SHEETS.layout } = {}) {
  const head = [['On site', has(page.start) || has(page.finish) ? `${page.start || '____'} to ${page.finish || '____'}${hoursText(page) ? ` (${hoursText(page)})` : ''}` : ''],
    ...sheet.head.map(([k, label]) => [label === 'Instr.' ? 'Instrument' : label, page[k]])];
  // Written lines wrap in full; the ones left empty print as lines to write on
  const blank = head.filter(([, v]) => !has(v)).map(([k]) => [k, '']);
  const blocks = head.filter(([, v]) => has(v)).map(([k, v]) => ({ type: 'text', text: `${k}: ${String(v).trim()}` }));
  if (blank.length) blocks.push({ type: 'fields', items: blank });
  blocks.push({ type: 'space' });
  const setups = usedSetups(page);
  if (setups.length) blocks.push({ type: 'table', title: 'Setup residuals', cols: [{ h: 'Setup', wrap: true }, { h: 'Horiz.', align: 'r' }, { h: 'Elev.', align: 'r' }],
    rows: setups.map((s) => ({ cells: [s.on, s.h, s.v].map((x) => String(x || '').trim()) })) }, { type: 'space' });
  const rows = page.rows.filter(rowUsed);
  const note = (r) => [String(r.where || '').trim(), r.geo ? `Location: ${geoText(r.geo, unit(j))}` : ''].filter(Boolean).join('\n');
  const work = (r) => [r.time || '', r.what || '', r.qty || ''].map((s) => String(s).trim());
  blocks.push(rows.length ? { type: 'table', title: sheet.work, ...(narrow ? {
    cols: [{ h: 'Time' }, { h: 'Work', wrap: true }, { h: sheet.qty, ...(sheet.id === 'topo' ? { wrap: true } : { align: 'r' }) }],
    rows: rows.flatMap((r) => [{ cells: work(r), bold: true }, ...(note(r) ? [{ note: note(r) }] : [])]),
  } : {
    cols: [{ h: 'Time' }, { h: 'Work', wrap: true }, { h: sheet.qty, ...(sheet.id === 'topo' ? { wrap: true } : { align: 'r' }) }, { h: sheet.where, wrap: true }],
    rows: rows.map((r) => ({ cells: [...work(r), note(r)] })),
  }) } : { type: 'text', text: 'Nothing written for this day yet.', gray: 0.4 });
  const total = sheet.totals(page), n = photosOn(j, page.date);
  if (total) blocks.push({ type: 'space' }, { type: 'text', text: `Total: ${total}`, bold: true });
  if (n) blocks.push({ type: 'text', text: `Site photos that day: ${n}` });
  for (const [k, title] of [['problems', 'Problems'], ['left', sheet.left], ['notes', 'Additional notes']]) {
    if (!has(page[k])) continue;
    blocks.push({ type: 'heading', text: title }, ...String(page[k]).trim().split('\n').map((text) => ({ type: 'text', text })));
  }
  blocks.push({ type: 'notes', min: 3, fill: true });
  return { title: sheet.title, sub: sub(j, longDay(page.date)), footer: `${sheet.foot} ${page.date}`, blocks };
}

/** Photo log: every site photo with when it was taken and its lat/long. Oldest first. */
export function photosReport(j, list, { date = new Date() } = {}) {
  const u = unit(j);
  const sorted = [...list].sort((a, b) => String(a.time).localeCompare(String(b.time)));
  const rows = sorted.map((ph, i) => {
    const t = new Date(ph.time), g = ph.geo;
    const when = t.toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    const what = [ph.tag ? `[${ph.tag}]` : '', ph.caption || '', ph.name ? `(${ph.name})` : ''].filter(Boolean).join(' ');
    const where = g ? `${formatLatLon(g)}${accuracyText(g, u) ? ` ${accuracyText(g, u)}` : ''}\n${sourceText(g)}` : 'No location';
    return { cells: [String(i + 1), when, what || null, where] };
  });
  const blocks = [];
  if (rows.length) blocks.push({ type: 'table', title: 'Photos', cols: [{ h: '#' }, { h: 'Taken' }, { h: 'Tag / caption', wrap: true }, { h: 'Lat/long (WGS84)', wrap: true }], rows });
  else blocks.push({ type: 'text', text: 'No photos yet.', gray: 0.4 });
  if (sorted.some((ph) => ph.geo)) blocks.push({ type: 'text', text: `Photo GPS is read from the picture itself; phone GPS is the phone's location when the photo was added. ${GPS_NOTE}`, gray: 0.4 });
  blocks.push({ type: 'notes', min: 3, fill: true });
  const n = sorted.length, withLoc = sorted.filter((ph) => ph.geo).length;
  return { title: 'Photo log', sub: sub(j, `${n} photo${n === 1 ? '' : 's'}, ${withLoc} with location`, today(date)), footer: 'Photo log', blocks };
}

/** The job's points (PNEZD). */
export function pointsReport(j, { date = new Date() } = {}) {
  const cd = j.coordDecimals ?? 3;
  const z = (p) => (p.z === '' || p.z == null ? '' : fixed(Number(p.z), cd));
  return {
    title: 'Points', sub: sub(j, `${j.points.length} points`, `Units ${unit(j)}`, today(date)), footer: 'Points',
    blocks: [
      { type: 'table', cols: [{ h: 'Point' }, { h: 'Northing', align: 'r' }, { h: 'Easting', align: 'r' }, { h: 'Elev', align: 'r' }, { h: 'Description', wrap: true }],
        rows: j.points.map((p) => ({ cells: [String(p.name), fixed(Number(p.n), cd), fixed(Number(p.e), cd), z(p), p.desc || ''] })) },
      { type: 'notes', min: 3, fill: true },
    ],
  };
}

/**
 * Boundary monuments: a summary table, then each monument with its shot,
 * description, photo GPS and how far it is from the calculated position.
 */
export function monumentsReport(j, { narrow = false, date = new Date() } = {}) {
  const u = unit(j), cd = j.coordDecimals ?? 3;
  const list = j.monuments || [];
  const blocks = [{ type: 'fields', items: [['Date', today(date)], ['Crew', '']] }];
  if (!list.length) blocks.push({ type: 'text', text: 'No monuments yet.', gray: 0.4 });
  else {
    blocks.push({ type: 'table', title: 'Monuments', cols: [{ h: 'Monument' }, { h: 'Point' }, { h: 'Status' }, { h: 'Description', wrap: true }, { h: 'Held' }],
      rows: list.map((m) => ({ cells: [m.name || '', has(m.pt) ? String(m.pt) : '', statusLabel(m.status), describe(m, u), heldText(m.held)] })) });
  }
  for (const m of list) {
    const p = has(m.pt) ? findPoint(j, m.pt) : null;
    const g = monGeo(j, m);
    const items = [['Point', has(m.pt) ? String(m.pt) : '—'], ['Status', statusLabel(m.status)]];
    if (p) {
      items.push(['Northing', fx(Number(p.n), cd) ?? '—'], ['Easting', fx(Number(p.e), cd) ?? '—']);
      if (has(p.z)) items.push(['Elevation', fx(Number(p.z), cd) ?? '—']);
    }
    if (heldText(m.held)) items.push(['Held', heldText(m.held)]);
    const inner = [{ type: 'heading', text: [m.name, has(m.pt) ? `pt ${m.pt}` : ''].filter(Boolean).join(' · ') || 'Monument' },
      { type: 'kv', items, cols: narrow ? 2 : 3 },
      { type: 'text', text: describe(m, u) }];
    if (p?.desc) inner.push({ type: 'text', text: `Shot description: ${p.desc}${p.file ? ` (from ${p.file})` : ''}`, gray: 0.35 });
    const o = calcOffset(j, m, findPoint);
    if (o) inner.push({ type: 'text', text: `From calculated position (pt ${m.calc}): ${offsetText(o, u, j.dirMode)}` });
    if (g) {
      const ref = geoRefFor(j, findPoint, { skip: m.id });
      const q = ref ? ref.toGrid(g.lat, g.lon) : null;
      const gap = q && p ? Math.hypot(Number(p.n) - q.n, Number(p.e) - q.e) : NaN;
      inner.push({ type: 'text', text: `Photo location: ${geoText(g, u)}${Number.isFinite(gap) ? `, ${fixed(gap, 1)} ${u} from the shot` : ''}` });
    }
    const n = monPhotos(j, m).length;
    if (n) inner.push({ type: 'text', text: `${n} photo${n === 1 ? '' : 's'} in the photo log, tagged ${m.name || m.pt}.`, gray: 0.4 });
    if (has(m.notes)) inner.push({ type: 'text', text: `Notes: ${m.notes}` });
    blocks.push({ type: 'group', blocks: inner });
  }
  if (list.some((m) => monGeo(j, m))) blocks.push({ type: 'text', text: GPS_NOTE, gray: 0.4 });
  blocks.push({ type: 'notes', min: 3, fill: true });
  return { title: 'Boundary monuments', sub: sub(j, `${list.length} monument${list.length === 1 ? '' : 's'}`, today(date)), footer: 'Boundary monuments', blocks };
}

/** A file name for the PDF, such as traverse_Boundary_loop.pdf */
export function pdfName(kind, name) {
  const base = `${kind}_${name || ''}`.replace(/[^\w-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
  return `${base}.pdf`;
}

/** Horizontal curve: the curve parts, a sketch, and the stakeout deflections from the PC. */
export function curveReport(j, c, { narrow = false, date = new Date(), name = '' } = {}) {
  const u = unit(j), cd = j.coordDecimals ?? 3, sd = j.secDecimals ?? 0;
  const sta = (v) => curveStation(v, j.units);
  const dms = (v) => formatDMS(v, sd);
  const blocks = [crewFields(date)];
  const items = [
    ['Delta (central angle)', `${dms(c.delta)} ${c.right ? 'right' : 'left'}`],
    ['Radius', `${fixed(c.R, 3)} ${u}`],
    ...(j.units === 'm' ? [] : [['Degree of curve, arc', dms(c.Da)], ['Degree of curve, chord', Number.isFinite(c.Dc) ? dms(c.Dc) : '—']]),
    ['Tangent T', `${fixed(c.T, 3)} ${u}`], ['Curve length L', `${fixed(c.L, 3)} ${u}`], ['Long chord LC', `${fixed(c.LC, 3)} ${u}`],
    ['External E', `${fixed(c.E, 3)} ${u}`], ['Middle ordinate M', `${fixed(c.M, 3)} ${u}`],
  ];
  if (c.stations) items.push(['PC station', sta(c.stations.PC)], ['PI station', sta(c.stations.PI)], ['PT station', sta(c.stations.PT)]);
  blocks.push({ type: 'kv', items });
  if (c.stations) blocks.push({ type: 'text', text: `PT = PC + L. Ahead on the tangent, PI + T would be ${sta(c.stations.PIplusT)}; stationing runs ${fixed(c.stations.PIplusT - c.stations.PT, 2)} ${u} shorter around the curve.`, gray: 0.35 });

  // Sketch: real coordinates when the PI is known, otherwise the curve's own shape
  const o = curveOutline(c);
  let map = (p) => p, north = false;
  if (c.coords) {
    const a = (c.coords.backAz * Math.PI) / 180, P0 = c.coords.PC;
    // local x is to the right of the back tangent, local y is along it
    map = ([x, y]) => [P0.e + y * Math.sin(a) + x * Math.cos(a), P0.n + y * Math.cos(a) - x * Math.sin(a)];
    north = true;
  }
  const PC = map([0, 0]), PI = map(o.PI), PT = map(o.PT);
  const stakePts = (c.stakes || []).filter((s) => !s.label).map((s) => {
    const t = s.arc / c.R, side = c.right ? 1 : -1;
    const [x, y] = map([side * c.R * (1 - Math.cos(t)), c.R * Math.sin(t)]);
    return { x, y, label: '' };
  });
  blocks.push({ type: 'plot', north, height: narrow ? 170 : 230, poly: o.arc.map(map),
    segs: [{ a: PC, b: PI, dash: true }, { a: PI, b: PT, dash: true }],
    pts: [{ x: PC[0], y: PC[1], label: 'PC' }, { x: PI[0], y: PI[1], label: 'PI', mark: 'square' }, { x: PT[0], y: PT[1], label: 'PT' }, ...stakePts],
    caption: north ? 'Curve from the PI and back tangent, not to a set scale' : 'Shape of the curve, not oriented or to scale' });

  if (c.stakes?.length) {
    const rows = c.stakes.map((s) => ({ bold: !!s.label, cells: narrow
      ? [`${sta(s.sta)}${s.label ? ` ${s.label}` : ''}`, dms(s.defl), fixed(s.chord, 3), s.sub ? fixed(s.sub, 3) : '']
      : [sta(s.sta), s.label, fixed(s.arc, 3), dms(s.defl), fixed(s.chord, 3), s.sub ? fixed(s.sub, 3) : ''] }));
    blocks.push({ type: 'table', title: 'Stakeout from the PC, backsight on the PI',
      cols: narrow ? [{ h: 'Station' }, { h: 'Deflection', align: 'r' }, { h: 'Chord PC', align: 'r' }, { h: 'Chord', align: 'r' }]
        : [{ h: 'Station' }, { h: 'Point' }, { h: 'Arc from PC', align: 'r' }, { h: 'Deflection', align: 'r' }, { h: 'Chord from PC', align: 'r' }, { h: 'Chord from last', align: 'r' }],
      rows: [...rows, { note: `Deflections turned ${c.right ? 'right' : 'left'} from the back tangent (PC toward the PI); the deflection to the PT is half of Delta.` }] });
    if (c.coords) {
      blocks.push({ type: 'table', title: 'Stake coordinates', cols: [{ h: 'Station' }, { h: 'Northing', align: 'r' }, { h: 'Easting', align: 'r' }],
        rows: [...c.stakes.map((s) => ({ bold: !!s.label, cells: [`${sta(s.sta)}${s.label ? ` ${s.label}` : ''}`, fixed(s.n, cd), fixed(s.e, cd)] })),
          { cells: ['PI', fixed(c.coords.PI.n, cd), fixed(c.coords.PI.e, cd)] }, { cells: ['Center', fixed(c.coords.center.n, cd), fixed(c.coords.center.e, cd)] }] });
    }
  } else blocks.push({ type: 'text', text: 'Enter a PI or PC station to get the stakeout table.', gray: 0.4 });
  blocks.push({ type: 'notes', min: 3, fill: true });
  const t = `Horizontal curve${name ? `: ${name}` : ''}`;
  return { title: t, sub: sub(j, `Units ${u}`), footer: t, blocks };
}

/** Vertical curve: PVC, PVI, PVT, high or low point, and elevations at the station interval. */
export function verticalCurveReport(j, v, { narrow = false, date = new Date(), name = '' } = {}) {
  const u = unit(j);
  const sta = (x) => curveStation(x, j.units);
  const pct = (g) => `${signed(g, 3)}%`;
  const blocks = [crewFields(date)];
  blocks.push({ type: 'kv', items: [
    ['Grade in g1', pct(v.g1)], ['Grade out g2', pct(v.g2)], ['Grade change A', `${pct(v.A)} (${v.kind})`],
    ['Curve length', `${fixed(v.length, 2)} ${u}`], ['K', Number.isFinite(v.K) ? fixed(v.K, 1) : '—'], ['Rate of change', `${signed(v.rate, 3)}% per 100 ${u}`],
    ['PVC', `${sta(v.pvc.sta)}  el ${fixed(v.pvc.elev, 3)}`], ['PVI', `${sta(v.pvi.sta)}  el ${fixed(v.pvi.elev, 3)}`], ['PVT', `${sta(v.pvt.sta)}  el ${fixed(v.pvt.elev, 3)}`],
    [v.turning ? `${v.turning.kind === 'high' ? 'High' : 'Low'} point` : 'High / low point', v.turning ? `${sta(v.turning.sta)}  el ${fixed(v.turning.elev, 3)}` : 'Not on the curve'],
    ['Middle ordinate e', `${signed(v.middle, 3)} ${u}`],
  ] });
  // Profile with the elevations stretched so the curve reads
  const lo = Math.min(v.pvc.elev, v.pvt.elev, v.pvi.elev, v.turning?.elev ?? Infinity);
  const hi = Math.max(v.pvc.elev, v.pvt.elev, v.pvi.elev, v.turning?.elev ?? -Infinity);
  const ex = Math.max(1, Math.min(200, (v.length * 0.3) / Math.max(hi - lo, 1e-6)));
  const P = (s, z) => [s - v.pvc.sta, (z - lo) * ex];
  const poly = [];
  for (let i = 0; i <= 48; i++) {
    const x = (v.length * i) / 48;
    poly.push(P(v.pvc.sta + x, v.pvc.elev + (v.g1 / 100) * x + ((v.A / 100) * x * x) / (2 * v.length)));
  }
  const at = (r) => { const [x, y] = P(r.sta, r.elev); return { x, y, label: r.label }; };
  blocks.push({ type: 'plot', north: false, height: narrow ? 140 : 180, poly,
    segs: [{ a: P(v.pvc.sta, v.pvc.elev), b: P(v.pvi.sta, v.pvi.elev), dash: true }, { a: P(v.pvi.sta, v.pvi.elev), b: P(v.pvt.sta, v.pvt.elev), dash: true }],
    pts: [{ ...at({ ...v.pvi, label: 'PVI' }), mark: 'square' }, at({ ...v.pvc, label: 'PVC' }), at({ ...v.pvt, label: 'PVT' }),
      ...(v.turning ? [at({ ...v.turning, label: v.turning.kind === 'high' ? 'High' : 'Low' })] : [])],
    caption: `Profile, vertical exaggerated about ${fixed(ex, 0)}x` });
  blocks.push({ type: 'table', title: 'Curve elevations',
    cols: [{ h: 'Station' }, { h: narrow ? 'Tangent' : 'Tangent elev', align: 'r' }, { h: 'Offset', align: 'r' }, { h: narrow ? 'Curve' : 'Curve elev', align: 'r' }, { h: 'Grade', align: 'r' }],
    rows: v.rows.map((r) => ({ bold: !!r.label, cells: [`${sta(r.sta)}${r.label ? ` ${r.label}` : ''}`, fixed(r.tangent, 3), signed(r.offset, 3), fixed(r.elev, 3), `${signed(r.grade, 3)}%`] })) });
  if (v.at) blocks.push({ type: 'text', text: `At ${sta(v.at.sta)}: elevation ${fixed(v.at.elev, 3)}, grade ${signed(v.at.grade, 3)}%${v.at.onCurve ? '' : ' (on the tangent, off the curve)'}.` });
  blocks.push({ type: 'notes', min: 3, fill: true });
  const t = `Vertical curve${name ? `: ${name}` : ''}`;
  return { title: t, sub: sub(j, `Units ${u}`), footer: t, blocks };
}

/** Line offsets: the line, a plan sketch, and the offset points. names[i] is the number of r.points[i]. */
export function lineOffsetReport(j, r, names, { narrow = false, date = new Date() } = {}) {
  const u = unit(j), cd = j.coordDecimals ?? 3;
  const z = (v) => (v == null ? '' : fixed(v, cd));
  const end = (p) => `N ${fixed(p.n, cd)}  E ${fixed(p.e, cd)}${p.z == null ? '' : `  el ${fixed(p.z, cd)}`}`;
  const sloped = r.grade != null;
  const groups = new Map();
  for (const p of r.points) groups.set(p.index, [...(groups.get(p.index) || []), p]);
  const xy = (p) => [p.e, p.n];
  const blocks = [crewFields(date),
    { type: 'kv', cols: narrow ? 1 : 2, items: [['Start A', end(r.a)], ['End B', end(r.b)], ['Length', `${fixed(r.length, cd)} ${u}`],
      [`${dirLabel(j)} A to B`, formatDirection(r.az, j.dirMode, j.secDecimals)], ...(sloped ? [['Line slope', `${signed(r.grade, 3)}%`]] : [])] },
    { type: 'plot', height: narrow ? 170 : 230, poly: [xy(r.a), xy(r.b)],
      segs: [...groups.values()].map((g) => ({ a: xy(g[0]), b: xy(g[g.length - 1]), dash: true })),
      pts: [{ x: r.a.e, y: r.a.n, label: 'A', mark: 'square' }, { x: r.b.e, y: r.b.n, label: 'B', mark: 'square' }, ...r.points.map((p) => ({ x: p.e, y: p.n, label: '' }))],
      caption: 'Line A to B with its offsets dashed, not to a set scale' }];
  const place = [{ h: 'Point' }, { h: 'Offset' }, { h: 'Along', align: 'r' }];
  const placeCells = (p, i) => [names[i], offsetTag(p), alongTag(p)];
  const xyCols = [{ h: 'Northing', align: 'r' }, { h: 'Easting', align: 'r' }], xyCells = (p) => [fixed(p.n, cd), fixed(p.e, cd)];
  const zCols = [{ h: 'Elev', align: 'r' }, ...(sloped ? [{ h: 'Line elev', align: 'r' }] : [])], zCells = (p) => [z(p.z), ...(sloped ? [z(p.lineZ)] : [])];
  if (narrow) {
    blocks.push({ type: 'table', title: 'Offset coordinates', cols: [place[0], ...xyCols, zCols[0]], rows: r.points.map((p, i) => ({ cells: [names[i], ...xyCells(p), z(p.z)] })) });
    blocks.push({ type: 'table', title: 'Where each point is', cols: [...place, ...zCols.slice(1)], rows: r.points.map((p, i) => ({ cells: [...placeCells(p, i), ...zCells(p).slice(1)] })) });
  } else blocks.push({ type: 'table', title: 'Offset points', cols: [...place, ...xyCols, ...zCols], rows: r.points.map((p, i) => ({ cells: [...placeCells(p, i), ...xyCells(p), ...zCells(p)] })) });
  blocks.push({ type: 'text', text: `Left and right are facing A to B. Along is the distance from A in ${u}.`, gray: 0.35 });
  blocks.push({ type: 'notes', min: 3, fill: true });
  return { title: 'Line offsets', sub: sub(j, `Units ${u}`), footer: 'Line offsets', blocks };
}
