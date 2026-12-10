// Pipe sizes and types screen: a reference graphic plus size tables.
// Kept apart from app.js so it only needs a tools-grid entry and a route there.
import {
  MATERIALS, LEGACY, SHAPES, LOCATE_COLORS, ABBREVIATIONS, material, sizeRows, invertOffsets, inchFrac,
} from './pipes.js';
import { fixed } from './num.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n3 = (v) => (Number.isFinite(v) ? fixed(v, 3) : '—');
const n2 = (v) => (Number.isFinite(v) ? fixed(v, 2) : '—');

export const pipesIcon = `<svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><circle cx="9" cy="17" r="6" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="9" cy="17" r="3.2" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="21" cy="19.5" r="4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 25h23" stroke="currentColor" stroke-width="2"/><path d="M16 4h9M16 8h6" stroke="currentColor" stroke-width="2"/></svg>`;

const CSS = `
#pipes-view .tabs button { white-space: nowrap; }
.pipe-chips { display: flex; gap: 8px; flex-wrap: wrap; }
.pipe-chips button { display: inline-flex; align-items: center; gap: 8px; min-height: 40px; padding: 6px 12px; border-radius: 999px; font-weight: 600; }
.pipe-chips button[aria-pressed="true"] { background: var(--ink); color: var(--surface); border-color: var(--ink); }
.pipe-dot { width: 14px; height: 14px; border-radius: 50%; border: 1px solid rgba(0,0,0,.35); flex: none; display: inline-block; }
.pipe-sizes { display: flex; gap: 6px; flex-wrap: wrap; }
.pipe-sizes button { min-width: 52px; min-height: 40px; padding: 6px 8px; font-family: var(--f-data); font-weight: 500; }
.pipe-sizes button[aria-pressed="true"] { background: var(--accent); color: var(--accent-ink); border-color: var(--accent); }
.pipe-hero { display: grid; gap: 16px; grid-template-columns: minmax(0, 1fr); align-items: start; }
@media (min-width: 760px) { .pipe-hero { grid-template-columns: 280px minmax(0, 1fr); } }
.pipe-xs { width: 100%; max-width: 300px; height: auto; display: block; margin: 0 auto; }
.pipe-xs text, .pipe-scale text, .pipe-shape text { font-family: var(--f-data); fill: var(--ink); }
.pipe-scale-wrap { overflow-x: auto; -webkit-overflow-scrolling: touch; border: 1px solid var(--line); border-radius: 8px; background: var(--surface-2); }
.pipe-scale { display: block; height: auto; }
.pipe-shapes { display: grid; gap: 12px; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); }
.pipe-shape { width: 100%; max-width: 240px; height: auto; display: block; margin: 4px auto 0; }
.pipe-colors { display: grid; gap: 8px; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); }
.pipe-color { display: flex; gap: 10px; align-items: center; padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); }
.pipe-color .sw { width: 42px; height: 42px; border-radius: 6px; flex: none; border: 1px solid rgba(0,0,0,.25); display: grid; place-items: center; font-weight: 700; font-size: .8rem; }
.pipe-table tr.sel td { background: var(--accent-soft); }
.pipe-table tbody tr { cursor: pointer; }
.pipe-abbr { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 4px 14px; margin: 0; }
.pipe-abbr dt { font-family: var(--f-data); font-weight: 600; }
.pipe-abbr dd { margin: 0; }
.pipe-off { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 12px; padding: 6px 0; border-bottom: 1px solid var(--line); }
.pipe-off b { font-family: var(--f-data); font-weight: 500; }
`;

function ensureCss() {
  if (document.getElementById('pipes-css')) return;
  const s = document.createElement('style');
  s.id = 'pipes-css'; s.textContent = CSS;
  document.head.appendChild(s);
}

// ---------- graphics ----------

/** Cross-section of one pipe, drawn to scale, with invert, crown and top marked. */
export function crossSectionSvg(mat, d) {
  const id = d.id, hasOd = Number.isFinite(d.od), od = hasOd ? d.od : id + (mat.key === 'cmp' ? 1 : 0);
  const R = 84, cx = 104, cy = 108;
  const ro = R, ri = R * (id / od);
  const corrugated = mat.key === 'hdpe' || mat.key === 'cmp';
  const ring = corrugated
    ? `<circle cx="${cx}" cy="${cy}" r="${(ro + ri) / 2}" fill="none" stroke="${mat.color}" stroke-width="${Math.max(ro - ri, 4)}" stroke-dasharray="5 3"/>
       <circle cx="${cx}" cy="${cy}" r="${ri + 1}" fill="none" stroke="${mat.color}" stroke-width="2"/>`
    : `<circle cx="${cx}" cy="${cy}" r="${ro}" fill="${mat.color}" stroke="rgba(0,0,0,.35)"/>
       <circle cx="${cx}" cy="${cy}" r="${ri}" style="fill:var(--surface)" stroke="rgba(0,0,0,.35)"/>`;
  // Labels sit to the right of the pipe with a leader line, pushed apart when the wall is thin.
  const lx = cx + ro + 12;
  const label = (y, ly, text) => `<circle cx="${cx}" cy="${y}" r="3" style="fill:var(--accent)"/>
    <path d="M${cx} ${y}L${lx - 4} ${ly}" style="stroke:var(--accent)" stroke-width="1.2" fill="none"/>
    <text x="${lx}" y="${ly + 4}" font-size="11" font-weight="600">${text}</text>`;
  const yTop = cy - ro, yCr = cy - ri, yInv = cy + ri;
  const lyTop = yTop - 4, lyCr = Math.max(yCr, lyTop + 16);
  return `<svg class="pipe-xs" viewBox="0 0 270 230" role="img" aria-label="${esc(`${d.nominal} inch ${mat.name} cross-section`)}">
    <defs><marker id="pa" viewBox="0 0 8 8" refX="4" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L8 4L0 8z" style="fill:var(--ink)"/></marker></defs>
    ${ring}
    <path d="M${cx - ri + 2} ${cy}H${cx + ri - 2}" style="stroke:var(--ink)" stroke-width="1" marker-start="url(#pa)" marker-end="url(#pa)"/>
    <text x="${cx}" y="${cy - 6}" font-size="12" text-anchor="middle">ID ${n2(id)}"</text>
    ${hasOd ? label(yTop, lyTop, 'TOP') : ''}
    ${label(yCr, hasOd ? lyCr : yCr, 'CROWN')}
    ${label(yInv, yInv + 4, 'INVERT')}
    <path d="M${cx - ro} ${cy + ro + 12}H${cx + ro}" style="stroke:var(--muted)" stroke-width="1" marker-start="url(#pa)" marker-end="url(#pa)"/>
    <text x="${cx}" y="${cy + ro + 26}" font-size="12" text-anchor="middle">${hasOd ? `OD ${n2(d.od)}"` : 'OD varies with corrugation'}</text>
  </svg>`;
}

/** Every size of a material side by side, to scale, sitting on a common invert line. */
export function sizeScaleSvg(mat, rows, selected) {
  const maxOuter = Math.max(...rows.map((r) => (Number.isFinite(r.od) ? r.od : r.id)));
  const px = Math.min(4, 120 / maxOuter);
  const gap = 12, pad = 14, base = 0;
  let x = pad;
  const H = maxOuter * px + 44;
  const items = rows.map((r) => {
    const D = (Number.isFinite(r.od) ? r.od : r.id) * px;
    const cx = x + D / 2;
    x += Math.max(D, 26) + gap;
    const cy = H - 22 - D / 2 + base;
    const sel = r.nominal === selected;
    const inner = r.id * px / 2;
    return `<g data-pipe-size="${r.nominal}" style="cursor:pointer">
      <circle cx="${cx}" cy="${cy}" r="${D / 2}" fill="${mat.color}" stroke="${sel ? 'var(--accent)' : 'rgba(0,0,0,.35)'}" style="${sel ? 'stroke:var(--accent)' : ''}" stroke-width="${sel ? 3 : 1}"/>
      <circle cx="${cx}" cy="${cy}" r="${inner}" style="fill:var(--surface-2)"/>
      <text x="${cx}" y="${H - 6}" font-size="11" text-anchor="middle" font-weight="${sel ? 700 : 400}">${r.nominal}"</text>
    </g>`;
  }).join('');
  const W = x + pad - gap;
  return `<svg class="pipe-scale" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(mat.name)} sizes drawn to scale">
    <path d="M0 ${H - 22}H${W}" style="stroke:var(--muted)" stroke-dasharray="3 3"/>${items}</svg>`;
}

/** Outline of a non-round shape with rise and span marked. */
export function shapeSvg(kind, color = '#9a9d9f') {
  const ink = 'style="stroke:var(--ink)"';
  let body = '', rise = [120, 38, 120, 122], span = [44, 80, 196, 80];
  if (kind === 'ellipse') body = `<ellipse cx="120" cy="80" rx="82" ry="50" fill="none" stroke="${color}" stroke-width="12"/>`;
  if (kind === 'vellipse') { body = `<ellipse cx="120" cy="80" rx="46" ry="64" fill="none" stroke="${color}" stroke-width="12"/>`; rise = [120, 22, 120, 138]; span = [80, 80, 160, 80]; }
  if (kind === 'arch' || kind === 'parch') {
    body = `<path d="M44 112 C40 40 90 26 120 26 C150 26 200 40 196 112 C170 128 70 128 44 112Z" fill="none" stroke="${color}" stroke-width="${kind === 'parch' ? 10 : 12}" ${kind === 'parch' ? 'stroke-dasharray="5 3"' : ''}/>`;
    rise = [120, 32, 120, 116]; span = [50, 96, 190, 96];
  }
  if (kind === 'box') { body = `<rect x="40" y="26" width="160" height="104" rx="6" fill="none" stroke="${color}" stroke-width="12"/>`; rise = [120, 32, 120, 124]; span = [46, 78, 194, 78]; }
  const dim = (x1, y1, x2, y2) => `<path d="M${x1} ${y1}L${x2} ${y2}" ${ink} stroke-width="1" marker-start="url(#sa)" marker-end="url(#sa)"/>`;
  return `<svg class="pipe-shape" viewBox="0 0 240 160" role="img" aria-label="${kind} outline">
    <defs><marker id="sa" viewBox="0 0 8 8" refX="4" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L8 4L0 8z" style="fill:var(--ink)"/></marker></defs>
    ${body}${dim(...span)}${dim(...rise)}
    <text x="${span[0] + 8}" y="${span[1] - 6}" font-size="11">SPAN</text>
    <text x="${rise[0] + 6}" y="${rise[1] + 16}" font-size="11">RISE</text>
  </svg>`;
}

// ---------- screen ----------

/**
 * Draw the screen into `$main`.
 * @param {HTMLElement} $main
 * @param {{ units: 'ft'|'m', state: object, save: () => void }} opts  state is kept between visits
 */
export function renderPipes($main, { units = 'ft', state, save = () => {} }) {
  ensureCss();
  const st = state;
  st.tab = st.tab || 'materials';
  const mat = material(st.mat);
  st.mat = mat.key;
  const vi = Math.min(st.variant?.[mat.key] ?? 0, mat.variants.length - 1);
  const rows = sizeRows(mat, vi);
  let d = rows.find((r) => r.nominal === st.size?.[mat.key]) || rows.find((r) => r.nominal === 8) || rows[0];
  const u = units === 'm' ? 'm' : 'ft';
  const off = invertOffsets(d, u);

  const tabs = [['materials', 'Materials'], ['shapes', 'Shapes'], ['colors', 'Locate colors'], ['abbr', 'Terms']];
  let body = '';
  if (st.tab === 'materials') {
    const hasOd = rows.some((r) => Number.isFinite(r.od));
    const hasWall = rows.some((r) => Number.isFinite(r.wall));
    body = `
    <div class="pipe-chips" role="group" aria-label="Material">${MATERIALS.map((m) =>
      `<button type="button" data-pipe-mat="${m.key}" aria-pressed="${m.key === mat.key}"><span class="pipe-dot" style="background:${m.color}"></span>${esc(m.abbr)}</button>`).join('')}</div>

    <div class="panel stack">
      <div>
        <div class="row between"><h2 style="margin:0">${esc(mat.name)}</h2><span class="tag">${esc(mat.abbr)}</span></div>
        <div class="small muted">${esc(mat.standard)}</div>
      </div>
      <p style="margin:0"><b>Used for:</b> ${esc(mat.use)}</p>
      <p style="margin:0"><b>How to spot it:</b> ${esc(mat.look)}</p>
      ${mat.variants.length > 1 ? `<div class="seg" role="group" style="align-self:flex-start">${mat.variants.map((v, i) =>
        `<button type="button" data-pipe-var="${i}" aria-pressed="${i === vi}">${esc(v.label)}</button>`).join('')}</div>` : ''}
      <div class="pipe-sizes" role="group" aria-label="Size">${rows.map((r) =>
        `<button type="button" data-pipe-size="${r.nominal}" aria-pressed="${r.nominal === d.nominal}">${r.nominal}"</button>`).join('')}</div>

      <div class="pipe-hero">
        ${crossSectionSvg(mat, d)}
        <div class="stack" style="gap:10px">
          <div class="metrics">
            <div class="metric"><div class="k">Inside diameter</div><div class="v">${n3(d.id)}"</div><div class="s">${n3(d.id * (u === 'm' ? 0.0254 : 1 / 12))} ${u}</div></div>
            <div class="metric"><div class="k">Outside diameter</div><div class="v">${n3(d.od)}${Number.isFinite(d.od) ? '"' : ''}</div><div class="s">${Number.isFinite(d.od) ? `${n3(d.od * (u === 'm' ? 0.0254 : 1 / 12))} ${u}` : 'not set by the standard'}</div></div>
            <div class="metric"><div class="k">Wall</div><div class="v">${Number.isFinite(d.wall) ? `${n3(d.wall)}"` : '—'}</div><div class="s">${Number.isFinite(d.wall) ? inchFrac(d.wall) : mat.key === 'hdpe' ? 'profile wall' : 'not listed'}</div></div>
            <div class="metric"><div class="k">Nominal size</div><div class="v">${d.nominal}"</div><div class="s">${mat.sizedBy === 'id' ? 'is the inside diameter' : 'set by the outside diameter'}</div></div>
          </div>
          <div class="panel" style="background:var(--surface-2);padding:12px">
            <div class="eyebrow" style="margin-bottom:6px">From what you taped to the invert</div>
            <div class="pipe-off"><span>Outside top of pipe</span><b>invert = top − ${n3(off.topToInvert)} ${u}</b></div>
            <div class="pipe-off"><span>Inside crown</span><b>invert = crown − ${n3(off.crownToInvert)} ${u}</b></div>
            <div class="pipe-off"><span>Outside bottom</span><b>bottom = invert − ${n3(off.invertToBottom)} ${u}</b></div>
            <p class="small muted" style="margin:6px 0 0">On a measure down (rim minus tape), add these to the tape instead.</p>
          </div>
        </div>
      </div>
      ${mat.note ? `<p class="small muted" style="margin:0">${esc(mat.note)}</p>` : ''}
    </div>

    <div class="panel stack">
      <div class="row between"><h3 style="margin:0">Sizes to scale</h3><span class="small muted">Tap a pipe to pick it</span></div>
      <div class="pipe-scale-wrap">${sizeScaleSvg(mat, rows, d.nominal)}</div>
      <div class="scroll"><table class="pipe-table">
        <thead><tr><th>Size</th><th class="n">ID (in)</th>${hasOd ? '<th class="n">OD (in)</th>' : ''}${hasWall ? '<th class="n">Wall (in)</th>' : ''}<th class="n">ID (${u})</th></tr></thead>
        <tbody>${rows.map((r) => `<tr data-pipe-size="${r.nominal}" class="${r.nominal === d.nominal ? 'sel' : ''}">
          <td>${r.nominal}"</td><td class="n">${n3(r.id)}</td>${hasOd ? `<td class="n">${n3(r.od)}</td>` : ''}${hasWall ? `<td class="n">${Number.isFinite(r.wall) ? `${n3(r.wall)}${mat.key === 'rcp' ? ` <span class="muted">${inchFrac(r.wall)}</span>` : ''}` : '—'}</td>` : ''}<td class="n">${n3(r.id * (u === 'm' ? 0.0254 : 1 / 12))}</td></tr>`).join('')}</tbody>
      </table></div>
    </div>

    <div class="panel stack">
      <h3 style="margin:0">Older pipe you may find</h3>
      <div class="pipe-colors">${LEGACY.map((l) => `<div class="pipe-color" style="align-items:flex-start"><div><b>${esc(l.name)}</b> <span class="tag">${esc(l.abbr)}</span><div class="small muted">${esc(l.text)}</div></div></div>`).join('')}</div>
    </div>`;
  }
  if (st.tab === 'shapes') {
    body = `<div class="pipe-shapes">${SHAPES.map((s) => `<div class="panel stack" style="gap:8px">
      <div><b>${esc(s.name)}</b><div class="small muted">${esc(s.standard)}</div></div>
      ${shapeSvg(s.kind, s.kind === 'parch' ? '#b5bcc2' : '#9a9d9f')}
      <p class="small" style="margin:0">${esc(s.text)}</p>
      ${s.rows ? `<details><summary class="small"><b>Sizes</b> (equivalent round · rise × span, inches)</summary><div class="scroll" style="margin-top:6px"><table><thead><tr><th>Equiv.</th><th class="n">Rise</th><th class="n">Span</th></tr></thead><tbody>${s.rows.map(([eq, r, sp]) => `<tr><td>${eq}"</td><td class="n">${inchFrac(r)}</td><td class="n">${inchFrac(sp)}</td></tr>`).join('')}</tbody></table></div></details>` : ''}
    </div>`).join('')}</div>
    <p class="small muted" style="margin:0">For any non-round pipe, the invert is still the lowest inside point. Record rise × span (e.g. 19" × 30" HERCP) rather than a single size.</p>`;
  }
  if (st.tab === 'colors') {
    body = `<p class="small muted" style="margin:0">APWA Uniform Color Code for locate paint and flags.</p>
    <div class="pipe-colors">${LOCATE_COLORS.map(([hex, name, text]) => `<div class="pipe-color"><span class="sw" style="background:${hex}"></span><div><b>${esc(name)}</b><div class="small muted">${esc(text)}</div></div></div>`).join('')}</div>`;
  }
  if (st.tab === 'abbr') {
    body = `<div class="panel"><dl class="pipe-abbr">${ABBREVIATIONS.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl></div>`;
  }

  $main.innerHTML = `<div class="stack" id="pipes-view">
    <div><div class="eyebrow">Reference</div><h1>Pipe sizes and types</h1>
      <p class="small muted" style="margin:4px 0 0">Common sewer, storm and water pipe from the published standards. Sizes vary by maker and age, so confirm with plans when it matters.</p></div>
    <div class="tabs" role="tablist">${tabs.map(([k, l]) => `<button role="tab" aria-selected="${st.tab === k}" data-pipe-tab="${k}">${l}</button>`).join('')}</div>
    ${body}
  </div>`;

  const root = $main.querySelector('#pipes-view');
  root.addEventListener('click', (e) => {
    const el = e.target.closest('[data-pipe-tab], [data-pipe-mat], [data-pipe-var], [data-pipe-size]');
    if (!el) return;
    if (el.dataset.pipeTab) st.tab = el.dataset.pipeTab;
    if (el.dataset.pipeMat) st.mat = el.dataset.pipeMat;
    if (el.dataset.pipeVar) (st.variant = st.variant || {})[mat.key] = +el.dataset.pipeVar;
    if (el.dataset.pipeSize) (st.size = st.size || {})[mat.key] = +el.dataset.pipeSize;
    save();
    renderPipes($main, { units, state: st, save });
  });
}
