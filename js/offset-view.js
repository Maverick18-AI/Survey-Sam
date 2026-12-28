// Line offsets screen. The math is in offset.js; app.js only holds the tile, the route and the PDF case.
import { computeLineOffsets, numberOffsets, offsetTag, alongTag, LineOffsetError } from './offset.js';
import { formatDirection } from './angles.js';
import { fixed, signed } from './num.js';
import { pointsToCSV } from './traverse.js';
import { allPoints, findPoint } from './files.js';
import { nextPointNumber } from './points.js';
import { lineOffsetReport, pdfName } from './reports.js';
import { loadAi, aiReady, askAi, AiError, AI_PROVIDERS } from './ai.js';
import { OFFSET_SCHEMA, offsetPrompt, offsetProposal } from './offset-ai.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const offsetIcon = '<svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><path d="M4 18L18 4" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><path d="M11 25L25 11" stroke="currentColor" stroke-width="2" stroke-dasharray="3.5 3" stroke-linecap="round"/><path d="M11.5 11.5l6 6" stroke="currentColor" stroke-width="1.6"/><circle cx="18" cy="18" r="2.4" fill="currentColor"/></svg>';

const CSS = `
#offset-view .os { border: 1px solid var(--line); border-radius: 8px; padding: 12px; background: var(--surface-2); }
#offset-view .os-sketch { width: 100%; max-width: 440px; margin: 0 auto; height: auto; display: block; border: 1px solid var(--line); border-radius: 8px; background: var(--surface-2); }
#offset-view .os-sketch text { font-family: var(--f-data); font-size: 11px; font-weight: 600; fill: var(--ink); }
#offset-view .os-sketch .base { stroke: var(--ink); stroke-width: 2.4; }
#offset-view .os-sketch .off { stroke: var(--accent); stroke-width: 1.4; stroke-dasharray: 5 4; }
#offset-view .os-sketch .stake { fill: var(--surface); stroke: var(--accent); stroke-width: 1.8; }
#offset-view .os-sketch .dot { fill: var(--ink); }
`;

function ensureCss() {
  if (document.getElementById('offset-css')) return;
  const s = document.createElement('style');
  s.id = 'offset-css'; s.textContent = CSS;
  document.head.appendChild(s);
}

const newOffset = (side = 'R') => ({ dist: '', side, elev: 'own', z1: '', z2: '', dz: '' });

function defaults(st) {
  st.a = st.a || {}; st.b = st.b || {};
  if (!Array.isArray(st.offsets) || !st.offsets.length) st.offsets = [newOffset()];
}

function solve(st) {
  try { return { r: computeLineOffsets(st) }; } catch (e) {
    if (e instanceof LineOffsetError) return { error: e.message };
    throw e;
  }
}

const startNumber = (j, st) => String(st.start || '').trim() || nextPointNumber(allPoints(j));
const numbered = (j, st, r) => numberOffsets(r.points, startNumber(j, st), allPoints(j).map((p) => p.name), st.code);

/** For the app's Save PDF dialog: [report, file name], or null when there is nothing to print. */
export function lineOffsetPdf(j, st, opts) {
  if (!st) return null;
  defaults(st);
  const { r } = solve(st);
  return r?.points.length ? [lineOffsetReport(j, r, shownNames(j, st, r), opts), pdfName('line_offsets', st.code)] : null;
}

// What was last saved, so a second tap doesn't add the same points again and
// the table keeps showing the numbers they were saved under.
const signature = (j, st, r) => JSON.stringify([j.id, st.code || '', r.points.map((p) => [p.n, p.e, p.z])]);
function savedNames(j, st, r) {
  if (!st.saved || st.saved.sig !== signature(j, st, r)) return null;
  const have = new Set(j.points.map((p) => String(p.name)));
  return st.saved.names.every((n) => have.has(n)) ? st.saved.names : null;
}
const shownNames = (j, st, r) => savedNames(j, st, r) || numbered(j, st, r).map((p) => p.name);

function planSvg(r) {
  const W = 320, H = 230, pad = 34;
  const all = [r.a, r.b, ...r.points];
  const minE = Math.min(...all.map((p) => p.e)), maxE = Math.max(...all.map((p) => p.e));
  const minN = Math.min(...all.map((p) => p.n)), maxN = Math.max(...all.map((p) => p.n));
  const s = Math.min((W - 2 * pad) / Math.max(maxE - minE, 1e-9), (H - 2 * pad) / Math.max(maxN - minN, 1e-9));
  const ox = (W - s * (maxE - minE)) / 2, oy = (H - s * (maxN - minN)) / 2;
  const X = (p) => (ox + (p.e - minE) * s).toFixed(1), Y = (p) => (H - oy - (p.n - minN) * s).toFixed(1);
  const line = (p, q, c) => `<line class="${c}" x1="${X(p)}" y1="${Y(p)}" x2="${X(q)}" y2="${Y(q)}"/>`;
  const groups = new Map();
  for (const p of r.points) groups.set(p.index, [...(groups.get(p.index) || []), p]);
  // End labels sit outside the line, along its direction
  const L = Math.hypot(r.b.e - r.a.e, r.b.n - r.a.n), ue = (r.b.e - r.a.e) / L, un = (r.b.n - r.a.n) / L;
  const lab = (p, t, k) => `<text x="${(+X(p) + k * ue * 16).toFixed(1)}" y="${(+Y(p) - k * un * 16 + 4).toFixed(1)}" text-anchor="middle">${t}</text>`;
  return `<svg class="os-sketch" viewBox="0 0 ${W} ${H}" role="img" aria-label="Plan sketch of the line and its offsets">
    ${[...groups.values()].map((g) => line(g[0], g[g.length - 1], 'off')).join('')}
    ${line(r.a, r.b, 'base')}
    ${r.points.map((p) => `<circle class="stake" cx="${X(p)}" cy="${Y(p)}" r="3.4"/>`).join('')}
    <circle class="dot" cx="${X(r.a)}" cy="${Y(r.a)}" r="4"/><circle class="dot" cx="${X(r.b)}" cy="${Y(r.b)}" r="4"/>
    ${lab(r.a, 'A', -1)}${lab(r.b, 'B', 1)}
    <g transform="translate(${W - 16} 10)"><path d="M0 22V0M-4 7L0 0L4 7" fill="none" style="stroke:var(--ink)" stroke-width="1.5"/><text x="0" y="34" text-anchor="middle">N</text></g>
  </svg>`;
}

function resultsHtml(j, st, inFrame) {
  const u = j.units === 'm' ? 'm' : 'ft', cd = j.coordDecimals ?? 3;
  const { r, error } = solve(st);
  const wrap = (x) => `<div class="panel stack"><h3>Offset points</h3>${x}</div>`;
  if (error) return wrap(`<p class="muted" style="margin:0">${esc(error)}</p>`);
  const m = (k, v) => `<div class="metric"><div class="k">${k}</div><div class="v">${v}</div></div>`;
  const z = (v) => (v == null ? '' : fixed(v, cd));
  const saved = savedNames(j, st, r), names = shownNames(j, st, r);
  return wrap(`${planSvg(r)}
    <div class="metrics">${m('Line length', `${fixed(r.length, cd)} ${u}`)}${m('A to B', formatDirection(r.az, j.dirMode, j.secDecimals ?? 0))}
      ${r.grade == null ? '' : m('Line slope', `${signed(r.grade, 3)}%`)}</div>
    ${r.errors.map((t) => `<div class="notice err">${esc(t)}</div>`).join('')}
    ${r.points.length ? `<div class="scroll"><table><thead><tr><th>Point</th><th>Offset</th><th class="n">Along</th><th class="n">Elev</th>${r.grade == null ? '' : '<th class="n">Line elev</th>'}<th class="n">Northing</th><th class="n">Easting</th></tr></thead>
      <tbody>${r.points.map((p, i) => `<tr><td class="t">${esc(names[i])}</td><td class="t">${offsetTag(p)}</td><td class="n">${alongTag(p)}</td><td class="n"><b>${z(p.z)}</b></td>${r.grade == null ? '' : `<td class="n muted">${z(p.lineZ)}</td>`}<td class="n">${fixed(p.n, cd)}</td><td class="n">${fixed(p.e, cd)}</td></tr>`).join('')}</tbody></table></div>
    ${r.points.some((p) => p.z == null) ? '<p class="hint" style="margin:0">Points with no elevation are saved with the elevation blank.</p>' : ''}
    <div class="row"><button class="primary" data-os="save"${saved ? ' disabled' : ''}>${saved ? 'Saved to Points' : `Save ${r.points.length} to Points`}</button>
      <button data-os="csv">${inFrame ? 'Get' : 'Download'} CSV</button><button data-act="pdf" data-kind="offset">Save PDF</button></div>`
    : r.errors.length ? '' : '<p class="muted" style="margin:0">Enter an offset distance.</p>'}`);
}

// The request in progress or waiting for a yes. Not saved, and dropped when another job opens.
let asked = { jobId: '', busy: false, error: '', proposal: null };

/** What the AI wants to put in the boxes, in words, for the person to check first. */
function reviewHtml({ next, notes }, j) {
  const u = j.units === 'm' ? 'm' : 'ft', has = (v) => String(v ?? '').trim() !== '';
  const endText = (p) => [has(p.p) ? `Point ${p.p}` : '', has(p.n) || has(p.e) ? `N ${p.n || '?'}, E ${p.e || '?'}` : 'no coordinates', has(p.z) ? `el ${p.z}` : 'no elevation'].filter(Boolean).join(' · ');
  const elev = (o) => (o.elev === 'line' ? `<b>follows the line</b>${has(o.dz) ? ` ${esc(o.dz)} ${u}` : ''}`
    : has(o.z1) ? `its own, ${esc(o.z1)}${has(o.z2) ? ` to ${esc(o.z2)} at B` : ', level'}` : 'left blank');
  const rows = [['Start (A)', esc(endText(next.a))], ['End (B)', esc(endText(next.b))],
    ...next.offsets.map((o, i) => [`Offset ${i + 1}`, `${esc(has(o.dist) ? o.dist : '?')} ${u} ${{ L: 'left', R: 'right' }[o.side] || '<b>side?</b>'}<br>Elevation: ${elev(o)}`]),
    ...[['Every', next.interval, u], ['Past each end', next.extend, u], ['Other distances', next.others, u], ['First point #', next.start, ''], ['Description', next.code, '']]
      .filter(([, v]) => has(v)).map(([k, v, unit]) => [k, `${esc(v)} ${unit}`])];
  return `<div class="os stack" style="gap:10px"><b>Check this before using it</b>
    ${notes.map((t) => `<div class="notice">${esc(t)}</div>`).join('')}
    <table><tbody>${rows.map(([k, v]) => `<tr><td class="t small muted">${k}</td><td class="t" style="white-space:normal">${v}</td></tr>`).join('')}</tbody></table>
    <div class="row"><button class="primary" data-os="ai-use">Use these</button><button data-os="ai-drop">Cancel</button></div></div>`;
}

function askHtml(j, cfg) {
  const who = AI_PROVIDERS[cfg.provider];
  return `${asked.error ? `<div class="notice err">${esc(asked.error)}</div>` : ''}
    ${asked.proposal ? reviewHtml(asked.proposal, j) : `<div class="row"><button class="primary" data-os="ai-ask"${asked.busy ? ' disabled' : ''}>${asked.busy ? 'Working on it…' : 'Fill in the boxes'}</button></div>
    <p class="hint" style="margin:0">Goes to ${who.company} with your API key. You check it before anything changes.</p>`}`;
}

export function renderLineOffsets($main, { job: j, state: st, save, toast, addPoints, offerFile, inFrame }) {
  ensureCss();
  defaults(st);
  const u = j.units === 'm' ? 'm' : 'ft';
  const field = (path, label, { mode = 'decimal', hint = '', more = '' } = {}) => {
    const value = path.split('.').reduce((o, k) => o?.[k], st);
    return `<label>${label}${hint ? ` <span class="hint">${hint}</span>` : ''}<input class="num" ${mode === 'text' ? 'autocapitalize="characters"' : `inputmode="${mode}"`} data-of="${path}" value="${esc(value ?? '')}" autocomplete="off"${more}></label>`;
  };
  const seg = (path, options) => {
    const value = path.split('.').reduce((o, k) => o?.[k], st);
    return `<div class="seg" role="group">${options.map(([v, l]) => `<button type="button" data-oseg="${path}" data-val="${v}" aria-pressed="${value === v}">${l}</button>`).join('')}</div>`;
  };
  const end = (id, title) => `<div class="stack" style="gap:6px"><span class="eyebrow">${title}</span>
    <div class="grid2">${field(`${id}.p`, 'Point #', { mode: 'text', hint: 'if saved', more: ' list="os-points"' })}${field(`${id}.z`, `Elevation (${u})`, { hint: 'optional' })}
      ${field(`${id}.n`, 'Northing')}${field(`${id}.e`, 'Easting')}</div>
    <p class="hint" style="margin:0" id="os-miss-${id}"></p></div>`;
  const offset = (o, i) => `<div class="os stack" style="gap:10px">
    <div class="row between"><b>Offset ${i + 1}</b>${st.offsets.length > 1 ? `<button class="ghost icon-btn" data-os="del" data-i="${i}" aria-label="Remove offset ${i + 1}">✕</button>` : ''}</div>
    <div class="grid2">${field(`offsets.${i}.dist`, `Distance (${u})`)}<div class="stack" style="gap:4px"><span class="small">Side, facing A to B</span>${seg(`offsets.${i}.side`, [['L', 'Left'], ['R', 'Right']])}</div></div>
    <div class="stack" style="gap:4px"><span class="small">Elevation</span>${seg(`offsets.${i}.elev`, [['own', 'Its own'], ['line', 'Follow the line']])}</div>
    ${o.elev === 'line'
    ? `${field(`offsets.${i}.dz`, `Above or below the line (${u})`, { mode: 'text', hint: '− for below, blank for the same' })}
      <p class="hint" style="margin:0">Uses the line's elevation at each point. Past A or B it holds that end's elevation and doesn't carry the slope on.</p>`
    : `<div class="grid2">${field(`offsets.${i}.z1`, `Elevation (${u})`)}${field(`offsets.${i}.z2`, `At the B end (${u})`, { hint: 'blank = level' })}</div>
      <p class="hint" style="margin:0">Not tied to the slope of the line. One elevation makes the whole offset level.</p>`}
  </div>`;

  const cfg = loadAi();
  if (asked.jobId !== j.id) asked = { jobId: j.id, busy: false, error: '', proposal: null };
  const helper = aiReady(cfg) ? `<div class="panel stack"><h3>Ask for offsets</h3>
      <label>Say what you want in plain words<textarea id="os-ask" rows="3">${esc(st.ask || '')}</textarea></label><div class="stack" id="os-ai">${askHtml(j, cfg)}</div></div>`
    : `<p class="hint" style="margin:0">${cfg.on ? 'The AI helper is on but has no API key. <a href="#settings">Add it in Settings</a>.' : 'Want to ask in plain words? <a href="#settings">Turn on the AI helper in Settings</a>.'}</p>`;

  $main.innerHTML = `<div class="split" id="offset-view">
    <div class="stack">
      <div><div class="eyebrow">COGO</div><h1>Line offsets</h1></div>
      ${helper}
      <div class="panel stack"><div class="row between"><h3>Line</h3><button class="ghost small-btn" data-os="swap">Swap A and B</button></div>
        ${end('a', 'Start (A)')}${end('b', 'End (B)')}
        <datalist id="os-points">${allPoints(j).slice(0, 500).map((p) => `<option value="${esc(p.name)}">${esc(p.desc || '')}</option>`).join('')}</datalist></div>
      <div class="panel stack"><h3>Offsets</h3>${st.offsets.map(offset).join('')}
        <div class="row"><button data-os="add">+ Add offset</button></div></div>
      <div class="panel stack"><h3>Where along the line</h3>
        <p class="small muted" style="margin:0">You always get a point square to A and to B. Add more here if you need them.</p>
        <div class="grid2">${field('interval', `Every (${u})`)}${field('extend', `Past each end (${u})`)}</div>
        ${field('others', `Other distances from A (${u})`, { mode: 'text', hint: 'separate with spaces' })}</div>
      <div class="panel stack"><h3>Saving</h3>
        <div class="grid2">${field('start', 'First point #', { mode: 'text', hint: `blank = ${esc(nextPointNumber(allPoints(j)))}` })}${field('code', 'Description', { mode: 'text', hint: 'blank = OS' })}</div>
        <p class="hint" style="margin:0">Numbers already in this job are skipped, so no point is written over.</p></div>
    </div>
    <div class="sticky stack" id="offset-results"></div>
  </div>`;

  const root = $main.querySelector('#offset-view');
  const missing = (id) => {
    const p = String(st[id].p || '').trim();
    root.querySelector(`#os-miss-${id}`).textContent = p && !findPoint(j, p) ? `No point ${p} in this job. Type its coordinates.` : '';
  };
  const show = () => { root.querySelector('#offset-results').innerHTML = resultsHtml(j, st, inFrame); missing('a'); missing('b'); };
  const rerender = () => { save(); renderLineOffsets($main, { job: j, state: st, save, toast, addPoints, offerFile, inFrame }); };
  const put = (path, v) => { const ks = path.split('.'), k = ks.pop(); ks.reduce((o, x) => o[x], st)[k] = v; };
  show();

  const showAsk = () => { const el = root.querySelector('#os-ai'); if (el && root.isConnected) el.innerHTML = askHtml(j, cfg); };
  const ask = async () => {
    const words = String(st.ask || '').trim();
    if (!words || asked.busy) { if (!words) root.querySelector('#os-ask').focus(); return; }
    const mine = asked = { jobId: j.id, busy: true, error: '', proposal: null };
    showAsk();
    try {
      const answer = await askAi(cfg, { system: offsetPrompt(j.units), text: words, schema: OFFSET_SCHEMA, name: 'line_offsets' });
      mine.proposal = offsetProposal(answer, st, { units: u, find: (n) => findPoint(j, n) });
    } catch (e) {
      if (!(e instanceof AiError)) console.error(e);
      mine.error = e instanceof AiError ? e.message : 'The app could not use that answer. Try again.';
    }
    mine.busy = false;
    // The screen may have been redrawn while waiting, so update whichever one is showing now
    if (asked === mine) { const el = document.getElementById('os-ai'); if (el) el.innerHTML = askHtml(j, cfg); }
  };

  root.addEventListener('input', (e) => {
    if (e.target.id === 'os-ask') { st.ask = e.target.value; save(); return; }
    const path = e.target.dataset.of;
    if (!path) return;
    put(path, e.target.value);
    const [id, k] = path.split('.');
    if ((id === 'a' || id === 'b') && k === 'p') {
      // A saved point fills the boxes. If the number then stops matching, empty them
      // again, so one point's coordinates are never left under another's number.
      const p = findPoint(j, e.target.value);
      if (p || st[id].filled) {
        for (const c of ['n', 'e', 'z']) {
          st[id][c] = p && p[c] != null ? String(p[c]) : '';
          root.querySelector(`[data-of="${id}.${c}"]`).value = st[id][c];
        }
        st[id].filled = !!p;
      }
    } else if (id === 'a' || id === 'b') st[id].filled = false;
    save(); show();
  });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-os], [data-oseg]');
    if (!b) return;
    if (b.dataset.oseg) { put(b.dataset.oseg, b.dataset.val); rerender(); return; }
    const act = b.dataset.os;
    if (act === 'ai-ask') { ask(); return; }
    if (act === 'ai-drop') { asked.proposal = null; showAsk(); return; }
    if (act === 'ai-use') { Object.assign(st, asked.proposal.next); asked.proposal = null; rerender(); toast('Boxes filled in'); return; }
    if (act === 'swap') { [st.a, st.b] = [st.b, st.a]; rerender(); }
    if (act === 'add') {
      const last = st.offsets[st.offsets.length - 1];
      st.offsets.push(newOffset(last.side === 'R' ? 'L' : 'R')); rerender();
      $main.querySelector(`[data-of="offsets.${st.offsets.length - 1}.dist"]`)?.focus();
    }
    if (act === 'del') { st.offsets.splice(+b.dataset.i, 1); rerender(); }
    if (act !== 'save' && act !== 'csv') return;
    const { r } = solve(st);
    if (!r?.points.length) return;
    const names = shownNames(j, st, r);
    const pts = numbered(j, st, r).map((p, i) => ({ ...p, name: names[i] }));
    if (act === 'csv') { offerFile(`${j.quick ? 'line' : j.name.replace(/[^\w-]+/g, '_')}_offsets.csv`, pointsToCSV(pts, j.coordDecimals ?? 3), 'text/csv'); return; }
    if (savedNames(j, st, r)) return;
    addPoints(pts);
    st.saved = { sig: signature(j, st, r), names };
    st.start = '';
    toast(pts.length === 1 ? `Point ${names[0]} saved` : `Points ${names[0]} to ${names[names.length - 1]} saved`);
    rerender();
  });
}
