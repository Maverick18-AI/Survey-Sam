// Import screen for data collector files (js/collector.js does the reading).
// Kept apart from app.js like the pipe reference: app.js only gives it a route,
// a tools-grid entry and the callbacks below.
//
// ctx = {
//   job,                    the open job (read only here)
//   upsertPoints(points),   save points, returns { added, replaced }
//   addTraverse(t),         save a new traverse record and open it
//   addLevel(l),            save a new level run record and open it
//   newTraverse(name), newLevel(name),  blank records from store.js
//   toast(msg),
// }

import {
  readCollectorFile, ORDERS, FORMAT_LABELS, unitScale, scalePoints,
} from './collector.js';
import { toDDMMSS } from './angles.js';
import { fixed } from './num.js';
import { takeSharedFile, pickDriveFile } from './inbox.js';
import { driveToken, driveClient, clientId } from './backup-view.js';
import { GOOGLE_API_KEY } from './cloud-config.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fx = (v, d) => (Number.isFinite(v) ? fixed(v, d) : '');

export const importIcon = `<svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><rect x="3" y="3" width="12" height="18" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M6 8h6M6 12h6" stroke="currentColor" stroke-width="1.6"/><path d="M14 16h9m-3.5-3.5L23 16l-3.5 3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 25h16" stroke="currentColor" stroke-width="2"/></svg>`;

const CSS = `
#import-view .imp-drop { border: 2px dashed var(--line); border-radius: 10px; padding: 16px; display: grid; gap: 10px; background: var(--surface-2); }
#import-view .imp-drop.over { border-color: var(--accent); background: var(--accent-soft); }
#import-view .imp-file { display: flex; flex-wrap: wrap; gap: 6px 12px; align-items: baseline; }
#import-view .imp-file b { font-family: var(--f-data); font-weight: 600; word-break: break-all; }
#import-view .imp-opts { display: grid; gap: 12px; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); align-items: end; }
#import-view .imp-check { flex-direction: row; align-items: center; gap: 8px; min-height: 44px; }
#import-view .imp-check input { width: 22px; height: 22px; }
#import-view .imp-cols { display: flex; gap: 4px; flex-wrap: wrap; }
#import-view .imp-cols span { font-family: var(--f-data); font-weight: 600; font-size: .8rem; padding: 2px 8px; border-radius: 6px; background: var(--band); color: var(--band-ink); }
#import-view table td.dup { color: var(--accent-text); font-weight: 600; }
#import-view .imp-actions { display: flex; flex-wrap: wrap; gap: 10px; }
#import-view details summary { cursor: pointer; font-weight: 600; }
#import-view .imp-raw { font-family: var(--f-data); font-size: .8rem; white-space: pre; overflow-x: auto; max-height: 9em; margin: 0; padding: 8px; border-radius: 6px; background: var(--surface-2); border: 1px solid var(--line); }
`;

function ensureCss() {
  if (document.getElementById('import-css')) return;
  const s = document.createElement('style');
  s.id = 'import-css'; s.textContent = CSS;
  document.head.appendChild(s);
}

// The file stays in memory only while this screen is open; it is not saved.
const st = { text: '', name: '', opts: {}, unitsFrom: undefined, dup: 'replace', foot: 'usft' };

let driveBusy = '';      // "Opening Drive…" while the picker loads
let sharedChecked = false;

const COL_NAMES = { P: 'Point', N: 'Northing', E: 'Easting', Z: 'Elev', D: 'Desc', '-': 'skip' };
const UNIT_LABELS = { m: 'meters', usft: 'US survey feet', ft: 'international feet' };

/** Read the current file with the current options. */
function current(job) {
  if (!st.text) return null;
  // Files with no point column are numbered after the job's highest point number
  const top = Math.max(0, ...job.points.map((p) => Number(p.name)).filter(Number.isInteger));
  return readCollectorFile(st.text, st.name, { ...st.opts, start: top + 1 });
}

export function renderImport($main, ctx) {
  ensureCss();
  const j = ctx.job, cd = j.coordDecimals ?? 3, ju = j.units === 'm' ? 'm' : 'ft';
  const r = current(j);
  const from = r ? (st.unitsFrom !== undefined ? st.unitsFrom : r.fileUnits) : null;
  const k = r ? unitScale(from, ju, st.foot) : 1;
  const pts = r ? scalePoints(r.points, k) : [];
  const exists = new Set(j.points.map((p) => String(p.name)));
  const dups = pts.filter((p) => exists.has(String(p.name))).length;
  const toAdd = st.dup === 'skip' ? pts.length - dups : pts.length;

  const sel = (id, options, value, label) => `<label>${label}<select id="${id}">${options.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;

  const csvOpts = r && r.format === 'csv' ? `
      ${sel('imp-order', [...new Set([...ORDERS, r.order])].map((o) => [o, o.split('').map((c) => (c === '-' ? '·' : c)).join(' ')]), r.order, 'Column order')}
      ${sel('imp-delim', [['comma', 'Comma'], ['tab', 'Tab'], ['space', 'Spaces'], ['semicolon', 'Semicolon']], r.delim, 'Separated by')}
      <label class="imp-check"><input type="checkbox" id="imp-header" ${r.header ? 'checked' : ''}> First line is column names</label>` : '';

  const unitOpts = r ? `
      ${sel('imp-units', [['', `Same as job (${ju === 'm' ? 'meters' : 'feet'})`], ['m', 'Meters'], ['usft', 'US survey feet'], ['ft', 'International feet']], from ?? '', 'File units')}
      ${ju === 'ft' && from === 'm' ? sel('imp-foot', [['usft', 'US survey feet'], ['ft', 'International feet']], st.foot, 'Convert meters to') : ''}` : '';

  const order = r?.format === 'csv' ? r.order : 'PNEZD';
  const preview = pts.slice(0, 12);
  const trav = r?.traverse, lev = r?.level;

  $main.innerHTML = `
  <div class="stack" id="import-view">
    <div><div class="eyebrow">Points</div><h1>Import data collector file</h1>
      <p class="small muted" style="margin:4px 0 0">Point files (CSV or TXT in any column order), Carlson SurvCE/SurvPC .rw5, Trimble JobXML (.jxl) and Leica GSI (.gsi). The file is read on this device and is not uploaded.</p></div>

    <div class="panel stack">
      <div class="imp-drop" id="imp-drop">
        <div class="row">
          <label class="btn primary" style="flex-direction:row;font-size:1rem">Choose a file<input id="imp-file" type="file" accept=".csv,.txt,.rw5,.jxl,.xml,.gsi,.asc,.pnt,text/csv,text/plain,text/xml,application/xml" hidden></label>
          <button data-imp="drive" ${driveBusy ? 'disabled' : ''}>${driveBusy ? esc(driveBusy) : 'From Google Drive'}</button>
          <span class="small muted">or drop it here</span>
        </div>
        ${st.text ? `<div class="imp-file"><b>${esc(st.name || 'Pasted text')}</b><span class="tag">${esc(FORMAT_LABELS[r.format])}</span><button class="ghost" data-imp="clear">Clear</button></div>` : ''}
      </div>
      <details><summary>Files from email or the data collector</summary>
        <ul class="small" style="margin:8px 0 0;padding-left:20px">
          <li><b>From email:</b> tap the attachment's Save to Drive (or Add to Drive) button. Put it in the <b>Survey Sam inbox</b> folder if you like, then tap From Google Drive here.</li>
          <li><b>On Android</b> (phone or data collector): once Survey Sam is installed from Chrome, share the file from the Files app, Gmail or Trimble Access and pick Survey Sam. It opens here, ready to import.</li>
          <li><b>On iPhone:</b> save the attachment to Files, then tap Choose a file.</li>
        </ul>
      </details>
      <details ${st.text && !st.name ? 'open' : ''}><summary>Paste text instead</summary>
        <div class="stack" style="margin-top:8px">
          <textarea id="imp-paste" placeholder="101,5000.000,5000.000,100.25,IP FND">${st.name ? '' : esc(st.text)}</textarea>
          <div class="row"><button data-imp="paste">Read pasted text</button></div>
        </div>
      </details>
    </div>

    ${r ? `
    <div class="panel stack">
      <div class="row between"><h3>Check the columns</h3>
        ${sel('imp-format', Object.entries(FORMAT_LABELS), r.format, 'Read as')}</div>
      <div class="imp-opts">${csvOpts}${unitOpts}</div>
      ${r.format === 'csv' ? `<div class="imp-cols" aria-label="Columns">${order.split('').map((c) => `<span>${COL_NAMES[c] || c}</span>`).join('')}</div>` : ''}
      ${k !== 1 ? `<p class="small muted" style="margin:0">Coordinates are converted from ${UNIT_LABELS[from]} to ${ju === 'm' ? 'meters' : UNIT_LABELS[st.foot]} (× ${fixed(k, 8)}).</p>` : ''}
      ${r.format === 'jobxml' && ju === 'ft' ? '<p class="small muted" style="margin:0">JobXML always stores meters. Pick the foot your job uses.</p>' : ''}
      ${r.format === 'csv' ? `<details><summary>First lines of the file</summary><pre class="imp-raw">${esc(st.text.split(/\r?\n/).slice(0, 6).join('\n'))}</pre></details>` : ''}
      ${pts.length ? `<div class="scroll"><table>
        <thead><tr><th>Point</th><th class="n">Northing</th><th class="n">Easting</th><th class="n">Elev</th><th>Description</th></tr></thead>
        <tbody>${preview.map((p) => `<tr><td class="t${exists.has(String(p.name)) ? ' dup' : ''}">${esc(p.name)}</td><td class="n">${fx(p.n, cd)}</td><td class="n">${fx(p.e, cd)}</td><td class="n">${p.z === '' ? '' : fx(p.z, cd)}</td><td class="t">${esc(p.desc)}</td></tr>`).join('')}</tbody>
      </table></div>
      <p class="small muted" style="margin:0">${pts.length > preview.length ? `Showing ${preview.length} of ${pts.length} points. ` : ''}${dups ? `${dups} point number${dups === 1 ? ' is' : 's are'} already in this job (shown in orange).` : ''}</p>` : '<div class="notice">No points found with these settings. Check the column order and separator.</div>'}
      ${r.checks?.length ? `<details><summary>${r.checks.length} check shot${r.checks.length === 1 ? '' : 's'} to stored points</summary><div class="scroll"><table>
        <thead><tr><th>Point</th><th>From</th><th class="n">ΔN</th><th class="n">ΔE</th><th class="n">ΔZ</th></tr></thead>
        <tbody>${r.checks.map((c) => `<tr><td class="t">${esc(c.name)}</td><td class="t">${esc(c.from)}</td><td class="n">${fx(c.dN * k, cd)}</td><td class="n">${fx(c.dE * k, cd)}</td><td class="n">${fx(c.dZ * k, cd)}</td></tr>`).join('')}</tbody>
      </table></div><p class="small muted" style="margin:6px 0 0">Shot minus stored. The stored coordinates are kept.</p></details>` : ''}
      ${r.errors.length ? `<details><summary>${r.errors.length} line${r.errors.length === 1 ? '' : 's'} skipped</summary><ul class="small" style="margin:6px 0 0">${r.errors.slice(0, 20).map((e) => `<li>${esc(e)}</li>`).join('')}${r.errors.length > 20 ? '<li>…</li>' : ''}</ul></details>` : ''}
    </div>

    <div class="panel stack">
      <h3>Add to ${j.quick ? 'Quick work' : esc(j.name)}</h3>
      ${dups ? sel('imp-dup', [['replace', 'Replace them with the file’s values'], ['skip', 'Keep the ones in the job']], st.dup, 'Point numbers already in the job') : ''}
      <div class="imp-actions">
        <button class="primary" data-imp="points" ${toAdd ? '' : 'disabled'}>Import ${toAdd} point${toAdd === 1 ? '' : 's'}</button>
        ${trav ? `<button data-imp="traverse">Make a traverse (${trav.rows.length} course${trav.rows.length === 1 ? '' : 's'})</button>` : ''}
        ${lev ? `<button data-imp="level">Make a level run (${lev.rows.length} reading${lev.rows.length === 1 ? '' : 's'})</button>` : ''}
      </div>
      ${trav ? `<p class="small muted" style="margin:0">The traverse uses the TR shots from ${esc(trav.start)} with angles right, backsight ${esc(trav.backsight || 'by azimuth')}. Raw angles and horizontal distances go in as measured so the tool can check and adjust them.</p>` : ''}
      ${lev ? `<p class="small muted" style="margin:0">The level run uses the 331 backsight, 332 foresight and 333 intermediate readings from the level, in order.</p>` : ''}
    </div>` : ''}
  </div>`;

  wire($main.querySelector('#import-view'), $main, ctx, { r, pts, k, trav, lev, ju });
}

function wire(root, $main, ctx, { r, pts, k, trav, lev }) {
  const again = () => renderImport($main, ctx);
  const load = (text, name) => { Object.assign(st, { text, name, opts: {}, unitsFrom: undefined, dup: 'replace' }); again(); };
  // A file shared to the app on Android waits in the cache until this screen opens
  if (!sharedChecked) {
    sharedChecked = true;
    takeSharedFile().then((f) => {
      if (!f) return;
      load(f.text, f.name);
      ctx.toast(f.count > 1 ? `Opened ${f.name}. Share one file at a time to import the others.` : `Opened ${f.name || 'shared text'}`);
    }).catch(() => {}).finally(() => { sharedChecked = false; });
  }
  const readFile = (file) => file.text().then((t) => load(t, file.name)).catch(() => ctx.toast('That file could not be read'));

  root.addEventListener('change', (e) => {
    const el = e.target;
    if (el.id === 'imp-file' && el.files?.[0]) { readFile(el.files[0]); return; }
    if (el.id === 'imp-format') st.opts = { format: el.value };
    else if (el.id === 'imp-order') st.opts = { ...st.opts, format: 'csv', order: el.value, delim: r.delim, header: r.header };
    else if (el.id === 'imp-delim') st.opts = { ...st.opts, format: 'csv', delim: el.value, header: r.header, order: undefined };
    else if (el.id === 'imp-header') st.opts = { ...st.opts, format: 'csv', delim: r.delim, header: el.checked, order: r.order };
    else if (el.id === 'imp-units') st.unitsFrom = el.value || null;
    else if (el.id === 'imp-foot') st.foot = el.value;
    else if (el.id === 'imp-dup') st.dup = el.value;
    else return;
    again();
  });

  const drop = root.querySelector('#imp-drop');
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer?.files?.[0]; if (f) readFile(f); });

  root.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-imp]');
    if (!btn) return;
    const act = btn.dataset.imp;
    if (act === 'clear') { load('', ''); return; }
    if (act === 'drive') { fromDrive(ctx, load, again); return; }
    if (act === 'paste') {
      const t = root.querySelector('#imp-paste')?.value || '';
      if (!t.trim()) { ctx.toast('Paste some lines first'); return; }
      load(t, ''); return;
    }
    if (act === 'points') {
      const exists = new Set(ctx.job.points.map((p) => String(p.name)));
      const list = st.dup === 'skip' ? pts.filter((p) => !exists.has(String(p.name))) : pts;
      const res = ctx.upsertPoints(list.map(cleanPoint));
      const skipped = pts.length - list.length;
      ctx.toast(`${res.added} added, ${res.replaced} replaced${skipped ? `, ${skipped} kept` : ''}`);
      again(); return;
    }
    if (act === 'traverse' && trav) { ctx.addTraverse(traverseRecord(ctx, trav, pts, k)); return; }
    if (act === 'level' && lev) { ctx.addLevel(levelRecord(ctx, lev, k)); }
  });
}

/** Import from Drive: sign in (same Google account and permission as backup), then Google's picker. */
async function fromDrive(ctx, load, again) {
  if (driveBusy) return;
  if (!clientId()) { ctx.toast('Set up Google Drive under Jobs > Back up and restore first'); return; }
  try {
    driveBusy = 'Signing in…'; again();
    const token = await driveToken();
    driveBusy = 'Opening Drive…'; again();
    const gd = driveClient();
    let inboxId = '';
    try { inboxId = await gd.inbox(); } catch { /* the picker still searches all of Drive */ }
    const picked = await pickDriveFile({ token, apiKey: GOOGLE_API_KEY, clientId: clientId(), inboxId });
    if (!picked) { driveBusy = ''; again(); return; }
    driveBusy = 'Downloading…'; again();
    const text = await gd.readText(picked.id, picked.mimeType);
    driveBusy = '';
    load(text, /\.[a-z0-9]{2,4}$/i.test(picked.name) ? picked.name : `${picked.name}.csv`);
  } catch (e) {
    driveBusy = ''; again();
    ctx.toast(e?.message || 'Could not open Google Drive');
  }
}

const round = (v, d = 6) => (Number.isFinite(v) ? +v.toFixed(d) : v);
/** DDD.MMSS text, with tenths of a second only when the angle has them. */
const dms = (a) => { const t = toDDMMSS(a, 1); return t.endsWith('0') ? toDDMMSS(a, 0) : t; };
const cleanPoint = (p) => ({ name: String(p.name), n: round(p.n), e: round(p.e), z: p.z === '' ? '' : round(p.z), desc: String(p.desc || '').toUpperCase() });

/** A traverse record for the Traverse tool, from RW5 TR shots. */
export function traverseRecord(ctx, trav, pts, k = 1) {
  const t = ctx.newTraverse(trav.kind === 'loop' ? `Imported loop from ${trav.start}` : `Imported ${trav.start} to ${trav.rows[trav.rows.length - 1].to}`);
  const find = (name) => pts.find((p) => String(p.name) === String(name));
  const s = find(trav.start), end = find(trav.rows[trav.rows.length - 1].to);
  Object.assign(t, {
    kind: trav.kind,
    method: 'anglesRight',
    startName: trav.start,
    startN: s ? String(round(s.n, 4)) : '',
    startE: s ? String(round(s.e, 4)) : '',
    bsDir: Number.isFinite(trav.bsAz) ? dms(trav.bsAz) : '',
    endName: trav.kind === 'connecting' ? trav.rows[trav.rows.length - 1].to : '',
    endN: '', endE: '',
    rows: trav.rows.map((x) => ({ to: x.to, angle: dms(x.angle), dir: '', dist: String(round(x.dist * k, 4)) })),
  });
  // For a connecting traverse, fill the closing point only when the file
  // stored it (an SP or GS record): a value reduced from these same shots
  // would make the traverse close on itself.
  if (trav.kind === 'connecting' && end && trav.endKnown) Object.assign(t, { endN: String(round(end.n, 4)), endE: String(round(end.e, 4)) });
  return t;
}

/** A level run record for the Level run tool, from GSI staff readings. */
export function levelRecord(ctx, lev, k = 1) {
  const l = ctx.newLevel('Imported level run');
  const d = k === 1 ? 5 : 4; // converted readings don't need more than 0.0001
  const s = (v) => (v === '' ? '' : String(round(Number(v) * k, d)));
  Object.assign(l, {
    kind: lev.kind,
    startElev: lev.startElev === '' ? '' : s(lev.startElev),
    endElev: lev.kind === 'loop' && lev.startElev !== '' ? s(lev.startElev) : '',
    length: lev.length === '' ? '' : String(round(lev.length * k, 1)),
    rows: lev.rows.map((r) => ({ ...r, bs: s(r.bs), fs: s(r.fs), is: s(r.is) })),
  });
  return l;
}
