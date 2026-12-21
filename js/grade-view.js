// Grade and cut/fill staking screen. Kept apart from app.js (like pipes-view.js),
// so app.js only needs a tools-grid tile, a route and a PDF hook.
// Sheets live on the job as job.grades, so they go in the job backup.
import { computeGradeSheet, designElevation, parseStation, formatStation, gradeHI, GRADE_FROM, GRADE_ROUND } from './grade.js';
import { gradeReport, pdfName } from './reports.js';
import { fixed, signed } from './num.js';
import { uid } from './store.js';
import * as live from './live-sheet.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const has = (v) => v != null && String(v).trim() !== '';


const CSS = `
#grade-view .seg-row { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: center; justify-content: space-between; }
#grade-view .entry .w-sta { min-width: 104px; }
#grade-view .entry .w-os { min-width: 72px; width: 72px; }
#grade-view .entry .w-to { min-width: 64px; width: 72px; }
#grade-view .entry .w-el { min-width: 92px; width: 96px; }
#grade-view .entry .w-note { min-width: 120px; }
#grade-view .entry tr.bad td { background: var(--bad-soft); }
#grade-view .cf { font-family: var(--f-data); font-weight: 700; white-space: nowrap; }
#grade-view .cf.c { color: var(--bad); }
#grade-view .cf.f { color: var(--good); }
#grade-view .laths { display: flex; gap: 12px; overflow-x: auto; padding: 4px 2px 10px; -webkit-overflow-scrolling: touch; }
#grade-view .lath { flex: none; width: 128px; min-height: 190px; position: relative; display: flex; flex-direction: column; align-items: center; gap: 3px;
  padding: 28px 6px 22px; background: linear-gradient(90deg, #e9d3ad, #f3e2c3 40%, #e6cda4); color: #2a1d0c; border: 1px solid #b89a6a; border-radius: 3px 3px 0 0;
  clip-path: polygon(0 0, 100% 0, 100% 88%, 50% 100%, 0 88%); font-family: var(--f-data); font-size: .86rem; font-weight: 700; text-align: center; line-height: 1.25; }
#grade-view .lath::before { content: ''; position: absolute; left: 0; right: 0; top: 6px; height: 12px; background: var(--accent); }
#grade-view .lath .big { font-size: 1.15rem; }
#grade-view .lath-cap { font-size: .78rem; color: var(--muted); text-align: center; margin-top: 4px; }
#grade-view .legs { font-family: var(--f-data); font-size: .85rem; }
`;

function ensureCss() {
  if (document.getElementById('grade-css')) return;
  const s = document.createElement('style');
  s.id = 'grade-css'; s.textContent = CSS;
  document.head.appendChild(s);
}

export const newStake = () => ({ sta: '', off: '', to: '', design: '', shot: '', note: '' });

export function newGradeSheet(name = 'Grade sheet 1') {
  return {
    id: uid(), name,
    design: { mode: 'grade', elev: '', sta: '', grade: '', points: [{ sta: '', elev: '' }, { sta: '', elev: '' }] },
    shots: 'elev', bm: '', bs: '', hi: '', from: 'ground', round: '', lathElev: false, interval: '',
    stakes: [newStake(), newStake()],
  };
}

/** A curb line staked with a level, so the screen has something to show. */
export function exampleGradeSheet(units = 'ft') {
  const g = newGradeSheet('Example: curb flowline');
  if (units === 'm') {
    Object.assign(g.design, { mode: 'profile', points: [{ sta: '0+000', elev: '30.480' }, { sta: '0+060', elev: '31.560' }, { sta: '0+100', elev: '31.160' }] });
    Object.assign(g, { shots: 'rod', bm: '30.012', bs: '1.874', from: 'hub', interval: '20' });
    g.stakes = [['0+000', '1.406'], ['0+020', '1.210'], ['0+040', '0.874'], ['0+060', '0.360'], ['0+080', '0.662'], ['0+100', '0.890']]
      .map(([sta, shot]) => ({ ...newStake(), sta, off: '1.5 L', to: 'FL', shot }));
    return g;
  }
  Object.assign(g.design, { mode: 'profile', points: [{ sta: '1+00', elev: '100.00' }, { sta: '3+00', elev: '103.50' }, { sta: '4+00', elev: '102.25' }] });
  Object.assign(g, { shots: 'rod', bm: '98.62', bs: '5.37', from: 'hub', interval: '50' });
  g.stakes = [['1+00', '4.12'], ['1+50', '2.98'], ['2+00', '2.56'], ['2+50', '1.81'], ['3+00', '0.60'], ['3+50', '1.24'], ['4+00', '1.74']]
    .map(([sta, shot]) => ({ ...newStake(), sta, off: '5 L', to: 'FL', shot }));
  return g;
}

const sheetOf = (job, state) => (job.grades || []).find((x) => x.id === state.gradeId);

/** For the Save PDF dialog in app.js: [report, file name], or null. */
export function gradePdf(job, state, opts) {
  const g = sheetOf(job, state || {});
  if (!g) return null;
  const r = computeGradeSheet(g, job.units);
  return r.rows.some((x) => Number.isFinite(x.cutFill)) ? [gradeReport(job, g, r, opts), pdfName('grade', g.name)] : null;
}

function segHtml(key, value, options) {
  return `<div class="seg" role="group">${options.map(([v, l]) => `<button type="button" data-gseg="${key}" data-val="${v}" aria-pressed="${v === value}">${esc(l)}</button>`).join('')}</div>`;
}

/** Plain text for the clipboard: one line per stake plus its lath marks. */
export function gradeSheetText(job, g, r) {
  const u = r.units, d = u === 'm' ? 3 : 2;
  const L = [`GRADE STAKES - ${g.name}${job.quick ? '' : ` - ${job.name}`}`, `Cut/fill from: ${GRADE_FROM[g.from]?.label || GRADE_FROM.ground.label}${r.rod ? `   HI ${fixed(r.hi, d)}` : ''}`, ''];
  for (const x of r.rows) {
    const st = Number.isFinite(x.staValue) ? formatStation(x.staValue, u) : String(x.sta || `Row ${x.i + 1}`);
    L.push(x.error ? `${st}: ${x.error}` : `${st.padEnd(11)} design ${fixed(x.design, d).padStart(9)}  ground ${fixed(x.shotElev, d).padStart(9)}  ${x.cfText}   [${x.lath.join(' / ')}]`);
  }
  return L.join('\n');
}

export function renderGrade($main, { job, state, save = () => {}, toast = () => {}, copy = async () => {} }) {
  ensureCss();
  if (!Array.isArray(job.grades)) job.grades = [];
  const units = job.units === 'm' ? 'm' : 'ft', u = units, d = u === 'm' ? 3 : 2;
  const rerender = () => renderGrade($main, { job, state, save, toast, copy });
  let g = sheetOf(job, state);
  if (!g && job.grades.length) { g = job.grades[job.grades.length - 1]; state.gradeId = g.id; }

  const header = `<div><div class="eyebrow">Staking</div><h1>Grade and cut/fill</h1>
    <p class="small muted" style="margin:4px 0 0">Design grade at each stake, the cut or fill from your shot, offset stakes, and what to write on the lath.</p></div>`;

  if (!g) {
    $main.innerHTML = `<div class="stack" id="grade-view">${header}
      <div class="panel stack"><p style="margin:0">No grade sheets yet. Start one, or open the example to see how it works.</p>
        <div class="row"><button class="primary" data-g="new">+ New grade sheet</button><button data-g="example">Open the example</button></div></div></div>`;
    wire();
    return;
  }

  const des = g.design;
  const rod = g.shots === 'rod';
  const rounds = GRADE_ROUND[u];
  const hiCalc = gradeHI({ bm: g.bm, bs: g.bs });
  const designPanel = `<div class="panel stack">
    <div class="seg-row"><h3 style="margin:0">Design grade</h3>${segHtml('mode', des.mode, [['grade', 'Elevation and grade'], ['profile', 'Profile points']])}</div>
    ${des.mode === 'profile' ? `
      <div class="scroll"><table class="entry"><thead><tr><th>#</th><th>Station</th><th>Design elev. (${u})</th><th>Grade to next</th><th></th></tr></thead>
        <tbody>${des.points.map((p, i) => `<tr><td class="idx">${i + 1}</td>
          <td><input class="w-sta" id="gp${i}-sta" data-gp="${i}" data-f="sta" value="${esc(p.sta)}"></td>
          <td><input class="w-el" id="gp${i}-el" inputmode="decimal" data-gp="${i}" data-f="elev" value="${esc(p.elev)}"></td>
          <td class="legs" id="gleg${i}"></td>
          <td>${des.points.length > 1 ? `<button class="ghost icon-btn" data-g="del-pt" data-i="${i}" aria-label="Remove profile point ${i + 1}">✕</button>` : ''}</td></tr>`).join('')}</tbody></table></div>
      <div class="row"><button data-g="add-pt">+ Profile point</button></div>
      <p class="hint" style="margin:0">Grade breaks from the plan profile (PVIs). Straight grade between them; vertical curves are not applied.</p>`
    : `<div class="grid3">
        <label>Design elevation (${u})<input id="g-elev" class="num" inputmode="decimal" data-gd="elev" value="${esc(des.elev)}"></label>
        <label>At station<input id="g-sta" class="num" data-gd="sta" value="${esc(des.sta)}"></label>
        <label>Grade (%) <span class="hint">+ up, − down, 0 flat</span><input id="g-grade" class="num" inputmode="decimal" data-gd="grade" value="${esc(des.grade)}"></label>
      </div>
      <p class="hint" style="margin:0">Leave grade blank for a flat pad: every stake gets the same design elevation. Any stake can also take its own design elevation in the table.</p>`}
  </div>`;

  const shotsPanel = `<div class="panel stack">
    <div class="seg-row"><h3 style="margin:0">Shots</h3>${segHtml('shots', rod ? 'rod' : 'elev', [['elev', 'Elevations'], ['rod', 'Level rod readings']])}</div>
    ${rod ? `<div class="grid3">
      <label>Benchmark elev. (${u})<input id="g-bm" class="num" inputmode="decimal" data-gs="bm" value="${esc(g.bm)}"></label>
      <label>Backsight<input id="g-bs" class="num" inputmode="decimal" data-gs="bs" value="${esc(g.bs)}"></label>
      <label>HI <span class="hint">or type it</span><input id="g-hi" class="num" inputmode="decimal" data-gs="hi" value="${esc(g.hi)}" placeholder="${Number.isFinite(hiCalc) ? fixed(hiCalc, d) : ''}"></label>
    </div>` : '<p class="hint" style="margin:0">Type the elevation of each shot from the total station, GPS or level book.</p>'}
    <div class="grid3">
      <label>Cut/fill from<select id="g-from" data-gs="from">${Object.entries(GRADE_FROM).map(([k, v]) => `<option value="${k}" ${g.from === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select></label>
      <label>Round to<select id="g-round" data-gs="round">${rounds.map(([k, l]) => `<option value="${k}" ${(g.round || rounds[0][0]) === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
      <label>Station interval (${u}) <span class="hint">for + Next stake</span><input id="g-int" class="num" inputmode="decimal" data-gs="interval" value="${esc(g.interval)}" placeholder="${u === 'm' ? 20 : 50}"></label>
    </div>
    <label style="flex-direction:row;align-items:center;gap:10px;color:var(--ink)"><input type="checkbox" id="g-lathel" data-gs="lathElev" ${g.lathElev ? 'checked' : ''} style="width:22px;height:22px;flex:none;margin:0"><span>Write the design elevation on the lath (GR 101.25)</span></label>
  </div>`;

  const stakesPanel = `<div class="panel stack">
    <div class="row between"><h3 style="margin:0">Stakes</h3><span class="row" style="gap:8px"><span class="small muted">${rod ? 'Rod readings' : 'Elevations'} in ${u}</span>${live.sheetJumpButton('g-results')}</span></div>
    <div class="scroll"><table class="entry"><thead><tr><th>#</th><th>Station or name</th><th>Offset</th><th>To</th><th>Design</th><th>${rod ? 'Rod' : 'Shot elev.'}</th><th>Note</th><th></th></tr></thead>
      <tbody>${g.stakes.map((s, i) => `<tr id="gr${i}">
        <td class="idx">${i + 1}</td>
        <td><input class="w-sta" id="gs${i}-sta" data-gk="${i}" data-f="sta" value="${esc(s.sta)}"></td>
        <td><input class="w-os" id="gs${i}-off" data-gk="${i}" data-f="off" value="${esc(s.off)}"></td>
        <td><input class="w-to" id="gs${i}-to" data-gk="${i}" data-f="to" value="${esc(s.to)}"></td>
        <td><input class="w-el" id="gs${i}-des" inputmode="decimal" data-gk="${i}" data-f="design" value="${esc(s.design)}"></td>
        <td><input class="w-el" id="gs${i}-shot" inputmode="decimal" data-gk="${i}" data-f="shot" value="${esc(s.shot)}"></td>
        <td><input class="w-note" id="gs${i}-note" data-gk="${i}" data-f="note" value="${esc(s.note)}"></td>
        <td><button class="ghost icon-btn" data-g="del-stake" data-i="${i}" aria-label="Remove stake ${i + 1}">✕</button></td></tr>`).join('')}</tbody></table></div>
    <div class="row"><button data-g="add-stake">+ Next stake</button></div>
    <p class="hint" style="margin:0">Offset: 10 L, 10 R or −10 for left. To: the design point the offset is to, such as CL, EP, BC or FL. Design: leave blank to use the design grade (shown in gray), or type one for this stake.</p>
  </div>`;

  $main.innerHTML = `<div class="stack" id="grade-view">
    ${header}
    <div class="panel row" style="gap:10px">
      <label style="flex:1 1 200px">Grade sheet<select id="g-pick" data-g-pick>${job.grades.map((x) => `<option value="${esc(x.id)}" ${x.id === g.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      <label style="flex:1 1 200px">Name<input id="g-name" data-gs="name" value="${esc(g.name)}"></label>
      <div class="row" style="align-self:flex-end"><button data-g="new">+ New sheet</button><span id="g-del"><button class="danger ghost" data-g="ask-del">Delete</button></span></div>
    </div>
    <div class="split">
      <div class="stack">${designPanel}${shotsPanel}${stakesPanel}</div>
      <div class="sticky" id="g-results"></div>
    </div>
  </div>`;
  wire();
  results();

  function results() {
    const el = $main.querySelector('#g-results');
    if (!el) return;
    const r = computeGradeSheet(g, u);
    // Gray design placeholders, error marks and profile grades next to the inputs
    g.stakes.forEach((s, i) => {
      const inp = $main.querySelector(`#gs${i}-des`);
      const staV = parseStation(s.sta, u);
      const de = designElevation(g.design, staV, u);
      if (inp) inp.placeholder = Number.isFinite(de.elev) ? fixed(de.elev, d) : '';
      const row = r.rows.find((x) => x.i === i);
      $main.querySelector(`#gr${i}`)?.classList.toggle('bad', !!(row && row.error && has(s.shot)));
      const shotIn = $main.querySelector(`#gs${i}-shot`);
      if (shotIn) shotIn.setAttribute('aria-invalid', has(s.shot) && !Number.isFinite(Number(String(s.shot).replace(/,/g, ''))));
      const staIn = $main.querySelector(`#gs${i}-sta`);
      if (staIn) staIn.title = Number.isFinite(staV) ? formatStation(staV, u) : '';
    });
    if (g.design.mode === 'profile') {
      g.design.points.forEach((p, i) => { const c = $main.querySelector(`#gleg${i}`); if (c) c.textContent = ''; });
      // Label each leg on the row of its first point, matched by position in station order
      const order = g.design.points.map((p, i) => ({ i, sta: parseStation(p.sta, u), elev: Number(p.elev) }))
        .filter((p) => Number.isFinite(p.sta) && has(g.design.points[p.i].elev) && Number.isFinite(p.elev)).sort((a, b) => a.sta - b.sta);
      r.legs.forEach((l, k) => { const c = order[k] && $main.querySelector(`#gleg${order[k].i}`); if (c) c.textContent = Number.isFinite(l.grade) ? `${signed(l.grade, 3)}%` : ''; });
    }
    const s = r.summary;
    const cfClass = (t) => (t.startsWith('C') ? 'cf c' : t.startsWith('F') ? 'cf f' : 'cf');
    const sta = (x) => (Number.isFinite(x.staValue) ? formatStation(x.staValue, u) : esc(x.sta || `Row ${x.i + 1}`));
    const os = (x) => (x.offset?.dist > 0 ? `${fixed(x.offset.dist, 2).replace(/\.?0+$/, '')} ${x.offset.side || ''}` : '');
    const ok = r.rows.filter((x) => !x.error);
    // The stake sheet as it would be kept in the book: every stake row as typed, with
    // the design, grade rod and cut/fill filling in as soon as they can be worked.
    const stakeSheet = (r) => {
      const v = live.sheetVal;
      const byI = new Map(r.rows.map((x) => [x.i, x]));
      const rows = g.stakes.map((s, i) => ({ s, i, x: byI.get(i) })).filter(({ s }) => [s.sta, s.off, s.to, s.design, s.shot, s.note].some(has));
      const n = (x) => (Number.isFinite(x) ? fixed(x, d) : '');
      const cols = 4 + (r.rod ? 1 : 0);
      return `<div class="paper">
        ${live.sheetHead(`Grade stakes · ${g.name || 'Grade sheet'}`, live.sheetJobLine(job, [r.rod ? `HI ${Number.isFinite(r.hi) ? fixed(r.hi, d) : '____'}` : 'From shot elevations', u]))}
        <div class="scroll"><table class="paper-pipes"><thead><tr><th>Station / O/S</th><th>Design</th><th>${r.rod ? 'Rod' : 'Shot'}</th>${r.rod ? '<th>Grade rod</th>' : ''}<th>Cut/fill</th></tr></thead><tbody>
          ${rows.length ? rows.map(({ s, i, x }) => {
            const ok = x && !x.error;
            const staT = x && Number.isFinite(x.staValue) ? formatStation(x.staValue, u) : String(s.sta || '').trim();
            const osT = [String(s.off || '').trim(), has(s.to) ? `to ${String(s.to).trim()}` : ''].filter(Boolean).join(' ');
            return `<tr><td>${v(`g${i}s`, staT)}${osT ? `<br><span class="small" data-k="g${i}o">${esc(osT)}</span>` : ''}</td><td>${v(`g${i}d`, x ? n(x.design) : '')}</td><td>${v(`g${i}h`, String(s.shot || '').trim())}</td>
              ${r.rod ? `<td>${v(`g${i}r`, ok ? n(x.gradeRod) : '')}</td>` : ''}<td class="${ok ? cfClass(x.cfText) : ''}">${v(`g${i}c`, ok ? x.cfText : '')}</td></tr>
              ${x && x.error && has(s.shot) ? `<tr><td colspan="${cols}" class="small" style="color:var(--bad)">${esc(x.error)}</td></tr>` : ''}
              ${has(s.note) ? `<tr><td colspan="${cols}" class="small">${esc(s.note)}</td></tr>` : ''}`;
          }).join('') : `<tr><td colspan="${cols}" class="small muted">Enter stakes and shots to fill in the sheet.</td></tr>`}
        </tbody></table></div>
      </div>`;
    };
    el.innerHTML = `<div class="panel stack">
      <div class="row between"><h3>Cut and fill</h3><span class="small muted">Fills in as you type</span></div>
      <div class="metrics">
        <div class="metric hero"><div><div class="k">Stakes worked</div><div class="v">${s.stakes}</div></div><span class="pill">${s.cuts} cut · ${s.fills} fill · ${s.onGrade} on grade</span></div>
        <div class="metric"><div class="k">Largest cut</div><div class="v">${Number.isFinite(s.maxCut) ? `${fixed(s.maxCut, d)} ${u}` : '—'}</div></div>
        <div class="metric"><div class="k">Largest fill</div><div class="v">${Number.isFinite(s.maxFill) ? `${fixed(s.maxFill, d)} ${u}` : '—'}</div></div>
      </div>
      ${stakeSheet(r)}
      ${r.rows.some((x) => x.gradeRod < 0) ? '<div class="notice">Grade is above the instrument at some stakes, so the rod can\'t read it. Set up higher, or mark those from shot elevations.</div>' : ''}
      ${r.rod ? '<p class="hint" style="margin:0">Grade rod is the reading you would see with the rod sitting on grade. Cut or fill = rod reading − grade rod.</p>' : ''}
      ${ok.length ? `<h3 style="margin:6px 0 0">Lath marks</h3>
      <div class="laths">${ok.map((x) => `<div><div class="lath" aria-label="${esc(x.lath.join(', '))}">${x.lath.map((t) => `<span class="${t === x.cfText ? 'big' : ''}">${esc(t)}</span>`).join('')}</div><div class="lath-cap">Stake ${x.i + 1}</div></div>`).join('')}</div>` : ''}
      <div class="row no-print">
        <button class="primary" data-act="pdf" data-kind="grade">Save PDF</button>
        <button data-g="copy">Copy as text</button>
      </div>
    </div>`;
    live.flashSheet(el, `grade:${g.id}`);
  }

  function wire() {
    const root = $main.querySelector('#grade-view');
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-g], [data-gseg]');
      if (!b) return;
      if (b.dataset.gseg) {
        if (b.dataset.gseg === 'mode') g.design.mode = b.dataset.val;
        else g[b.dataset.gseg] = b.dataset.val;
        save(); rerender(); return;
      }
      switch (b.dataset.g) {
        case 'new': {
          const x = newGradeSheet(`Grade sheet ${job.grades.length + 1}`);
          job.grades.push(x); state.gradeId = x.id; save(); rerender();
          $main.querySelector('#g-name')?.select(); break;
        }
        case 'example': { const x = exampleGradeSheet(u); job.grades.push(x); state.gradeId = x.id; save(); rerender(); break; }
        case 'ask-del':
          $main.querySelector('#g-del').innerHTML = `<span class="row"><span class="small">Delete "${esc(g.name)}"?</span><button class="primary" data-g="del">Yes, delete</button><button data-g="keep">Cancel</button></span>`; break;
        case 'keep': rerender(); break;
        case 'del': job.grades = job.grades.filter((x) => x.id !== g.id); state.gradeId = null; save(); rerender(); break;
        case 'add-pt': g.design.points.push({ sta: '', elev: '' }); save(); rerender(); $main.querySelector(`#gp${g.design.points.length - 1}-sta`)?.focus(); break;
        case 'del-pt': g.design.points.splice(+b.dataset.i, 1); save(); rerender(); break;
        case 'add-stake': {
          // Carry on from the last stake that has a station, keeping its offset and design point
          const last = [...g.stakes].reverse().find((s) => Number.isFinite(parseStation(s.sta, u))) || g.stakes[g.stakes.length - 1];
          const next = newStake();
          if (last) {
            next.off = last.off; next.to = last.to;
            const sv = parseStation(last.sta, u), step = has(g.interval) ? Number(g.interval) : u === 'm' ? 20 : 50;
            if (Number.isFinite(sv) && Number.isFinite(step)) next.sta = formatStation(sv + step, u);
          }
          g.stakes.push(next); save(); rerender();
          $main.querySelector(`#gs${g.stakes.length - 1}-shot`)?.focus(); break;
        }
        case 'del-stake': g.stakes.splice(+b.dataset.i, 1); if (!g.stakes.length) g.stakes.push(newStake()); save(); rerender(); break;
        case 'copy': copy(gradeSheetText(job, g, computeGradeSheet(g, u)), 'Grade sheet copied'); break;
        default: break;
      }
    });
    const onEdit = (e) => {
      const el = e.target;
      if (el.matches('[data-g-pick]')) { if (e.type === 'change') { state.gradeId = el.value; save(); rerender(); } return; }
      if (!g) return;
      if (el.dataset.gd != null) { g.design[el.dataset.gd] = el.value; save(); results(); return; }
      if (el.dataset.gp != null) { g.design.points[+el.dataset.gp][el.dataset.f] = el.value; save(); results(); return; }
      if (el.dataset.gk != null) { g.stakes[+el.dataset.gk][el.dataset.f] = el.value; save(); results(); return; }
      if (el.dataset.gs != null) {
        const k = el.dataset.gs;
        g[k] = el.type === 'checkbox' ? el.checked : el.value; save();
        if (k === 'name') { const o = $main.querySelector(`#g-pick option[value="${CSS.escape(g.id)}"]`); if (o) o.textContent = el.value; }
        if (k === 'bm' || k === 'bs') { const h = $main.querySelector('#g-hi'); const v = gradeHI({ bm: g.bm, bs: g.bs }); if (h) h.placeholder = Number.isFinite(v) ? fixed(v, d) : ''; }
        results();
      }
    };
    root.addEventListener('input', onEdit);
    root.addEventListener('change', onEdit);
    // Enter on the last shot adds the next stake, like a data collector
    root.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !e.target.matches('[data-gk][data-f="shot"]')) return;
      if (+e.target.dataset.gk !== g.stakes.length - 1) return;
      e.preventDefault(); e.stopPropagation();
      root.querySelector('[data-g="add-stake"]')?.click();
    });
  }
}
