// Curves screen: horizontal and vertical curve calculators with stakeout tables.
// Kept apart from app.js so it only needs a tools-grid entry, a route and a PDF case there.
import { horizontalCurve, verticalCurve, curveOutline, formatStation, CurveError, KNOWN } from './curves.js';
import { formatDMS, formatDirection } from './angles.js';
import { fixed, signed } from './num.js';
import { curveReport, verticalCurveReport, pdfName } from './reports.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const curvesIcon = `<svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><path d="M3 24 C 7 10, 15 5, 25 4" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M3 24 L10 4 L25 4" fill="none" stroke="currentColor" stroke-width="1.3" stroke-dasharray="2.5 2"/><circle cx="3" cy="24" r="2.3" fill="currentColor"/><circle cx="25" cy="4" r="2.3" fill="currentColor"/><rect x="8.3" y="2.3" width="3.4" height="3.4" fill="currentColor"/></svg>`;

const CSS = `
#curves-view .tabs button { white-space: nowrap; }
.curve-sketch { width: 100%; max-width: 440px; margin: 0 auto; height: auto; display: block; border: 1px solid var(--line); border-radius: 8px; background: var(--surface-2); }
.curve-sketch text { font-family: var(--f-data); font-size: 11px; font-weight: 600; fill: var(--ink); }
.curve-sketch .arc { fill: none; stroke: var(--accent); stroke-width: 3; }
.curve-sketch .tan { fill: none; stroke: var(--muted); stroke-width: 1.2; stroke-dasharray: 5 4; }
.curve-sketch .dot { fill: var(--ink); }
.curve-sketch .stake { fill: var(--surface); stroke: var(--accent); stroke-width: 1.5; }
.curve-table tr.key td { font-weight: 600; background: var(--accent-soft); }
.curve-table td.lbl { color: var(--accent-text); font-weight: 700; }
`;

function ensureCss() {
  if (document.getElementById('curves-css')) return;
  const s = document.createElement('style');
  s.id = 'curves-css'; s.textContent = CSS;
  document.head.appendChild(s);
}

const unitOf = (j) => (j.units === 'm' ? 'm' : 'ft');

function defaults(st, j) {
  st.tab = st.tab === 'v' ? 'v' : 'h';
  st.h = st.h || {};
  st.v = st.v || {};
  const iv = j.units === 'm' ? '20' : '50';
  st.h.known = KNOWN[st.h.known] ? st.h.known : 'R';
  st.h.dir = st.h.dir === 'L' ? 'L' : 'R';
  st.h.stationAt = st.h.stationAt === 'PC' ? 'PC' : 'PI';
  if (st.h.interval == null) st.h.interval = iv;
  if (st.v.interval == null) st.v.interval = iv;
}

/** Work out the open curve, or return { error } with a message for the screen. */
function solve(j, st) {
  try {
    if (st.tab === 'v') return { v: verticalCurve({ ...st.v, units: j.units }) };
    return { h: horizontalCurve({ ...st.h, units: j.units }) };
  } catch (e) {
    if (e instanceof CurveError) return { error: e.message };
    throw e;
  }
}

/** For the app's Save PDF dialog: [report, file name], or null when there is nothing to print. */
export function curvePdf(j, st, opts) {
  if (!st) return null;
  defaults(st, j);
  const r = solve(j, st);
  if (r.h) return [curveReport(j, r.h, { ...opts, name: st.h.name }), pdfName('curve', st.h.name)];
  if (r.v) return [verticalCurveReport(j, r.v, { ...opts, name: st.v.name }), pdfName('vertical_curve', st.v.name)];
  return null;
}

// ---------- sketches ----------

function planSvg(c, j) {
  const o = curveOutline(c);
  // Rotate the local frame (back tangent up) to the real back tangent when it is known
  const a = c.coords ? (c.coords.backAz * Math.PI) / 180 : 0;
  const rot = ([x, y]) => [y * Math.sin(a) + x * Math.cos(a), y * Math.cos(a) - x * Math.sin(a)];
  const P = { PC: rot([0, 0]), PI: rot(o.PI), PT: rot(o.PT) };
  const arc = o.arc.map(rot);
  const stakes = (c.stakes || []).filter((s) => !s.label).map((s) => {
    const t = s.arc / c.R, side = c.right ? 1 : -1;
    return rot([side * c.R * (1 - Math.cos(t)), c.R * Math.sin(t)]);
  });
  const all = [...arc, P.PI];
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const W = 320, H = 220, pad = 30;
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const s = Math.min((W - 2 * pad) / Math.max(maxX - minX, 1e-9), (H - 2 * pad) / Math.max(maxY - minY, 1e-9));
  const ox = (W - s * (maxX - minX)) / 2, oy = (H - s * (maxY - minY)) / 2;
  const X = (p) => (ox + (p[0] - minX) * s).toFixed(1), Y = (p) => (H - oy - (p[1] - minY) * s).toFixed(1);
  const lab = (p, t) => {
    const cx = W / 2, cy = H / 2, x = +X(p), y = +Y(p);
    return `<text x="${x + (x >= cx ? 7 : -7)}" y="${y + (y < cy ? -6 : 14)}" text-anchor="${x >= cx ? 'start' : 'end'}">${t}</text>`;
  };
  return `<svg class="curve-sketch" viewBox="0 0 ${W} ${H}" role="img" aria-label="Sketch of the curve">
    <path class="tan" d="M${X(P.PC)} ${Y(P.PC)}L${X(P.PI)} ${Y(P.PI)}L${X(P.PT)} ${Y(P.PT)}"/>
    <path class="arc" d="M${arc.map((p) => `${X(p)} ${Y(p)}`).join('L')}"/>
    ${stakes.map((p) => `<circle class="stake" cx="${X(p)}" cy="${Y(p)}" r="3.2"/>`).join('')}
    <circle class="dot" cx="${X(P.PC)}" cy="${Y(P.PC)}" r="4"/><circle class="dot" cx="${X(P.PT)}" cy="${Y(P.PT)}" r="4"/>
    <rect class="dot" x="${+X(P.PI) - 3.5}" y="${+Y(P.PI) - 3.5}" width="7" height="7"/>
    ${lab(P.PC, 'PC')}${lab(P.PI, 'PI')}${lab(P.PT, 'PT')}
    ${c.coords ? `<g transform="translate(${W - 16} 10)"><path d="M0 22V0M-4 7L0 0L4 7" fill="none" style="stroke:var(--ink)" stroke-width="1.5"/><text x="0" y="34" text-anchor="middle">N</text></g>`
    : ''}
  </svg>${c.coords ? '' : '<p class="hint" style="margin:0">Not oriented: the back tangent is drawn up the page. Add the PI and back tangent under Coordinates to place it.</p>'}`;
}

function profileSvg(v) {
  const W = 320, H = 180, pad = 28;
  const pts = [];
  for (let i = 0; i <= 60; i++) {
    const x = (v.length * i) / 60;
    pts.push([x, v.pvc.elev + (v.g1 / 100) * x + ((v.A / 100) * x * x) / (2 * v.length)]);
  }
  const key = [[0, v.pvc.elev], [v.length / 2, v.pvi.elev], [v.length, v.pvt.elev]];
  const all = [...pts, ...key];
  const lo = Math.min(...all.map((p) => p[1])), hi = Math.max(...all.map((p) => p[1]));
  const X = (x) => (pad + (x / v.length) * (W - 2 * pad)).toFixed(1);
  const Y = (z) => (H - pad - ((z - lo) / Math.max(hi - lo, 1e-9)) * (H - 2 * pad)).toFixed(1);
  const t = v.turning ? [v.turning.sta - v.pvc.sta, v.turning.elev] : null;
  const lab = (x, z, text, below) => `<text x="${X(x)}" y="${+Y(z) + (below ? 16 : -8)}" text-anchor="middle">${text}</text>`;
  const pviBelow = v.A > 0;
  return `<svg class="curve-sketch" viewBox="0 0 ${W} ${H}" role="img" aria-label="Profile of the vertical curve">
    <path class="tan" d="M${X(0)} ${Y(v.pvc.elev)}L${X(v.length / 2)} ${Y(v.pvi.elev)}L${X(v.length)} ${Y(v.pvt.elev)}"/>
    <path class="arc" d="M${pts.map(([x, z]) => `${X(x)} ${Y(z)}`).join('L')}"/>
    <circle class="dot" cx="${X(0)}" cy="${Y(v.pvc.elev)}" r="4"/><circle class="dot" cx="${X(v.length)}" cy="${Y(v.pvt.elev)}" r="4"/>
    <rect class="dot" x="${+X(v.length / 2) - 3.5}" y="${+Y(v.pvi.elev) - 3.5}" width="7" height="7"/>
    ${t ? `<circle class="stake" cx="${X(t[0])}" cy="${Y(t[1])}" r="4.5"/>${lab(t[0], t[1], v.turning.kind === 'high' ? 'HIGH' : 'LOW', v.turning.kind === 'low')}` : ''}
    ${lab(0, v.pvc.elev, 'PVC', !pviBelow)}${lab(v.length / 2, v.pvi.elev, 'PVI', pviBelow)}${lab(v.length, v.pvt.elev, 'PVT', !pviBelow)}
  </svg><p class="hint" style="margin:0">Elevations are stretched to show the shape.</p>`;
}

// ---------- results ----------

function horizontalResults(c, j) {
  const u = unitOf(j), sd = j.secDecimals ?? 0, cd = j.coordDecimals ?? 3;
  const sta = (x) => formatStation(x, j.units);
  const m = (k, v, s = '') => `<div class="metric"><div class="k">${k}</div><div class="v">${v}</div>${s ? `<div class="s">${s}</div>` : ''}</div>`;
  const hasXY = !!c.coords;
  return `<div class="panel stack"><h3>Curve</h3>
    ${planSvg(c, j)}
    <div class="metrics">
      <div class="metric hero"><div><div class="k">Radius</div><div class="v">${fixed(c.R, 3)} ${u}</div></div></div>
      ${m('Delta Δ', formatDMS(c.delta, sd), c.right ? 'Curve to the right' : 'Curve to the left')}
      ${m('Tangent T', `${fixed(c.T, 3)} ${u}`)}
      ${m('Curve length L', `${fixed(c.L, 3)} ${u}`)}
      ${m('Long chord LC', `${fixed(c.LC, 3)} ${u}`)}
      ${m('External E', `${fixed(c.E, 3)} ${u}`)}
      ${m('Middle ordinate M', `${fixed(c.M, 3)} ${u}`)}
      ${j.units === 'm' ? '' : m('Degree of curve', formatDMS(c.Da, sd), `Arc. Chord: ${Number.isFinite(c.Dc) ? formatDMS(c.Dc, sd) : '—'}`)}
      ${c.stations ? `${m('PC', sta(c.stations.PC))}${m('PI', sta(c.stations.PI))}${m('PT', sta(c.stations.PT), `PC + L. PI + T is ${sta(c.stations.PIplusT)}`)}` : ''}
      ${hasXY ? `${m('PC coordinates', `N ${fixed(c.coords.PC.n, cd)}<br>E ${fixed(c.coords.PC.e, cd)}`)}${m('PT coordinates', `N ${fixed(c.coords.PT.n, cd)}<br>E ${fixed(c.coords.PT.e, cd)}`)}
        ${m('Radius point', `N ${fixed(c.coords.center.n, cd)}<br>E ${fixed(c.coords.center.e, cd)}`)}${m('Ahead tangent', formatDirection(c.coords.aheadAz, j.dirMode, sd))}` : ''}
    </div>
    <div class="row"><button class="primary" data-act="pdf" data-kind="curve">Save PDF</button></div>
  </div>
  ${c.stakes.length ? `<div class="panel stack"><h3>Stakeout from the PC</h3>
    <p class="small muted" style="margin:0">Set up on the PC, backsight the PI at zero, and turn each deflection ${c.right ? 'right' : 'left'}. Chord from PC is the distance from the instrument; chord from last is the tape from the previous stake.</p>
    <div class="scroll"><table class="curve-table"><thead><tr><th>Station</th><th></th><th class="n">Arc</th><th class="n">Deflection</th><th class="n">Chord from PC</th><th class="n">Chord from last</th>${hasXY ? '<th class="n">Northing</th><th class="n">Easting</th>' : ''}</tr></thead>
    <tbody>${c.stakes.map((s) => `<tr class="${s.label ? 'key' : ''}"><td>${sta(s.sta)}</td><td class="lbl">${s.label}</td><td class="n">${fixed(s.arc, 3)}</td><td class="n">${formatDMS(s.defl, sd)}</td><td class="n">${fixed(s.chord, 3)}</td><td class="n">${s.sub ? fixed(s.sub, 3) : ''}</td>${hasXY ? `<td class="n">${fixed(s.n, cd)}</td><td class="n">${fixed(s.e, cd)}</td>` : ''}</tr>`).join('')}</tbody></table></div>
  </div>` : '<p class="hint" style="margin:0">Enter a PI or PC station for the stakeout table.</p>'}`;
}

function verticalResults(v, j) {
  const u = unitOf(j);
  const sta = (x) => formatStation(x, j.units);
  const m = (k, val, s = '') => `<div class="metric"><div class="k">${k}</div><div class="v">${val}</div>${s ? `<div class="s">${s}</div>` : ''}</div>`;
  const tp = v.turning;
  return `<div class="panel stack"><h3>Curve</h3>
    ${profileSvg(v)}
    <div class="metrics">
      <div class="metric hero"><div><div class="k">${tp ? (tp.kind === 'high' ? 'High point' : 'Low point') : 'High / low point'}</div><div class="v">${tp ? `${sta(tp.sta)} · el ${fixed(tp.elev, 3)}` : 'Not on the curve'}</div></div></div>
      ${v.at ? m(`At ${sta(v.at.sta)}`, `el ${fixed(v.at.elev, 3)}`, `Grade ${signed(v.at.grade, 3)}%${v.at.onCurve ? '' : ', on the tangent'}`) : ''}
      ${m('PVC', sta(v.pvc.sta), `el ${fixed(v.pvc.elev, 3)}`)}
      ${m('PVI', sta(v.pvi.sta), `el ${fixed(v.pvi.elev, 3)}, curve ${fixed(v.pvi.elev + v.middle, 3)}`)}
      ${m('PVT', sta(v.pvt.sta), `el ${fixed(v.pvt.elev, 3)}`)}
      ${m('Grade change A', `${signed(v.A, 3)}%`, v.kind === 'crest' ? 'Crest curve' : v.kind === 'sag' ? 'Sag curve' : 'No change')}
      ${m('K', Number.isFinite(v.K) ? fixed(v.K, 1) : '—', `${u} per 1% of grade change`)}
      ${m('Rate of change', `${signed(v.rate, 3)}%`, `per 100 ${u}`)}
      ${m('Middle ordinate e', `${signed(v.middle, 3)} ${u}`, 'Curve minus PVI')}
    </div>
    <div class="row"><button class="primary" data-act="pdf" data-kind="curve">Save PDF</button></div>
  </div>
  <div class="panel stack"><h3>Elevations</h3>
    <div class="scroll"><table class="curve-table"><thead><tr><th>Station</th><th></th><th class="n">Tangent</th><th class="n">Offset</th><th class="n">Curve elev</th><th class="n">Grade</th></tr></thead>
    <tbody>${v.rows.map((r) => `<tr class="${r.label ? 'key' : ''}"><td>${sta(r.sta)}</td><td class="lbl">${r.label}</td><td class="n">${fixed(r.tangent, 3)}</td><td class="n">${signed(r.offset, 3)}</td><td class="n">${fixed(r.elev, 3)}</td><td class="n">${signed(r.grade, 3)}%</td></tr>`).join('')}</tbody></table></div>
  </div>`;
}

// ---------- screen ----------

export function renderCurves($main, { job, state, save = () => {} }) {
  ensureCss();
  const j = job, st = state, u = unitOf(j);
  defaults(st, j);
  const dirWord = j.dirMode === 'azimuth' ? 'azimuth' : 'bearing';
  const f = (path, label, ph = '', mode = 'decimal', hint = '') => {
    const [g, k] = path.split('.');
    return `<label>${label}${hint ? ` <span class="hint">${hint}</span>` : ''}<input class="num" ${mode === 'text' ? 'autocapitalize="characters"' : `inputmode="${mode}"`} data-cv="${path}" value="${esc(st[g][k] ?? '')}" placeholder="${esc(ph)}"></label>`;
  };
  const seg = (path, options) => {
    const [g, k] = path.split('.');
    return `<div class="seg" role="group">${options.map(([v, l]) => `<button type="button" data-cseg="${path}" data-val="${v}" aria-pressed="${st[g][k] === v}">${esc(l)}</button>`).join('')}</div>`;
  };
  const staPh = j.units === 'm' ? '1+234.567' : '12+34.56';
  let form;
  if (st.tab === 'h') {
    const h = st.h;
    const knownOpts = Object.entries(KNOWN).filter(([k]) => j.units !== 'm' || (k !== 'Da' && k !== 'Dc'));
    if (j.units === 'm' && (h.known === 'Da' || h.known === 'Dc')) h.known = 'R';
    form = `
      ${f('h.name', 'Curve name', 'e.g. C-1', 'text', 'optional')}
      <div class="grid2">${f('h.delta', 'Delta Δ (central angle)', '30.1500 or 30 15 00', 'text')}
        <div class="stack" style="gap:4px"><span class="small">Turns</span>${seg('h.dir', [['R', 'Right'], ['L', 'Left']])}</div></div>
      <div class="grid2">
        <label>Known part<select data-cv="h.known">${knownOpts.map(([k, l]) => `<option value="${k}" ${h.known === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        ${f('h.value', h.known === 'Da' || h.known === 'Dc' ? 'Degree of curve' : `${KNOWN[h.known]} (${u})`, h.known === 'Da' || h.known === 'Dc' ? '5.3000 per 100 ft' : '', h.known === 'Da' || h.known === 'Dc' ? 'text' : 'decimal')}
      </div>
      <div class="row between"><span class="small"><b>Station given at</b></span>${seg('h.stationAt', [['PI', 'PI'], ['PC', 'PC']])}</div>
      <div class="grid2">${f('h.station', `${h.stationAt} station`, staPh, 'text')}${f('h.interval', `Stake every (${u})`, j.units === 'm' ? '20' : '50')}</div>
      <details${h.piN || h.piE || h.backAz ? ' open' : ''}><summary class="small"><b>Coordinates</b> <span class="hint">optional, for N and E of every stake</span></summary>
        <div class="grid2" style="margin-top:8px">${f('h.piN', 'PI northing')}${f('h.piE', 'PI easting')}</div>
        ${f('h.backAz', `Back tangent ${dirWord}, PC toward PI`, j.dirMode === 'azimuth' ? 'e.g. 45.3015' : 'e.g. N45.3015E', 'text')}
      </details>`;
  } else {
    form = `
      ${f('v.name', 'Curve name', 'e.g. VC-1', 'text', 'optional')}
      <div class="grid2">${f('v.g1', 'Grade in g1 (%)', '-2.5', 'text')}${f('v.g2', 'Grade out g2 (%)', '3.0', 'text')}</div>
      <div class="grid2">${f('v.pviSta', 'PVI station', staPh, 'text')}${f('v.pviElev', `PVI elevation (${u})`)}</div>
      <div class="grid2">${f('v.length', `Curve length (${u})`, '400', 'decimal', 'horizontal')}${f('v.interval', `Elevations every (${u})`, j.units === 'm' ? '20' : '50')}</div>
      ${f('v.at', 'Station to check', staPh, 'text', 'optional: elevation and grade there')}
      <p class="hint" style="margin:0">Equal-tangent parabola, with the PVI halfway between the PVC and the PVT.</p>`;
  }

  $main.innerHTML = `<div class="split" id="curves-view">
    <div class="stack">
      <div><div class="eyebrow">Route curves</div><h1>Curves</h1></div>
      <div class="tabs" role="tablist">${[['h', 'Horizontal curve'], ['v', 'Vertical curve']].map(([k, l]) => `<button role="tab" aria-selected="${st.tab === k}" data-ctab="${k}">${l}</button>`).join('')}</div>
      <div class="panel stack">${form}</div>
    </div>
    <div class="sticky stack" id="curve-results"></div>
  </div>`;

  const root = $main.querySelector('#curves-view');
  const results = root.querySelector('#curve-results');
  const show = () => {
    const r = solve(j, st);
    if (r.error) results.innerHTML = `<div class="panel stack"><h3>Result</h3><p class="muted" style="margin:0">${esc(r.error)}</p></div>`;
    else results.innerHTML = r.h ? horizontalResults(r.h, j) : verticalResults(r.v, j);
  };
  show();
  const rerender = () => { save(); renderCurves($main, { job, state: st, save }); };
  root.addEventListener('click', (e) => {
    const el = e.target.closest('[data-ctab], [data-cseg]');
    if (!el) return;
    if (el.dataset.ctab) st.tab = el.dataset.ctab;
    else { const [g, k] = el.dataset.cseg.split('.'); st[g][k] = el.dataset.val; }
    rerender();
  });
  const onField = (e) => {
    const el = e.target.closest('[data-cv]');
    if (!el) return;
    const [g, k] = el.dataset.cv.split('.');
    st[g][k] = el.value;
    if (el.tagName === 'SELECT') { rerender(); return; }
    save(); show();
  };
  root.addEventListener('input', onField);
  root.addEventListener('change', (e) => { if (e.target.tagName === 'SELECT') onField(e); });
}
