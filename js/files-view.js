// File Explorer screen (route #files): the imported files on this job, like a small file explorer.
// Kept apart from app.js (like grade-view.js); app.js gives it a route, a tile
// and the callbacks below. js/files.js holds the data rules.
//
// ctx = { job, state, save(), toast(msg), offerFile(name, text, mime),
//         saveKmz(file), copyToPoints(points, fileName) -> { added, replaced }, importFile() }

import { sortedFiles, searchFiles, SOURCES } from './files.js';
import { pointsToCSV } from './traverse.js';
import { fixed } from './num.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fx = (v, d) => (v === '' || v == null || !Number.isFinite(Number(v)) ? '' : fixed(Number(v), d));

export const filesIcon = `<svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h6l3 3h9a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M8 14h12M8 18h8" stroke="currentColor" stroke-width="1.6"/></svg>`;

const CSS = `
#files-view .fl-list { display: grid; gap: 8px; }
#files-view .fl-item { display: grid; grid-template-columns: auto 1fr auto; gap: 4px 12px; align-items: center; text-align: left; width: 100%; padding: 12px 14px; min-height: 56px; }
#files-view .fl-item .ico { color: var(--accent-text); display: flex; }
#files-view .fl-item .nm { font-family: var(--f-data); font-weight: 600; word-break: break-all; }
#files-view .fl-item .meta { grid-column: 2; font-size: .82rem; color: var(--muted); }
#files-view .fl-item .count { grid-row: 1 / span 2; grid-column: 3; font-family: var(--f-data); font-weight: 700; }
#files-view .fl-actions { display: flex; flex-wrap: wrap; gap: 10px; }
#files-view .fl-file { font-family: var(--f-data); font-size: .76rem; color: var(--muted); }
`;

function ensureCss() {
  if (document.getElementById('files-css')) return;
  const s = document.createElement('style');
  s.id = 'files-css'; s.textContent = CSS;
  document.head.appendChild(s);
}

const when = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
};
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

export function renderFiles($main, ctx) {
  ensureCss();
  const j = ctx.job, st = ctx.state;
  j.files = j.files || [];
  const open = j.files.find((f) => f.id === st.open);
  $main.innerHTML = open ? fileHTML(j, open, st) : listHTML(j, st);
  wire($main, ctx);
  if (!open && st.focusSearch) { st.focusSearch = false; const s = $main.querySelector('#fl-search'); s?.focus(); s?.setSelectionRange(s.value.length, s.value.length); }
}

function listHTML(j, st) {
  const all = sortedFiles(j);
  const shown = searchFiles(all, st.q);
  return `
  <div class="stack" id="files-view">
    <div class="row between"><div><div class="eyebrow">${j.quick ? 'Quick work' : esc(j.name)}</div><h1>File Explorer</h1>
      <p class="small muted" style="margin:4px 0 0">Each imported file is kept on its own. Tools can use any point number in these files.</p></div>
      <button class="primary" data-fl="import">+ Import a file</button></div>
    ${all.length > 4 ? `<input id="fl-search" type="search" placeholder="Search" aria-label="Search files, point numbers or descriptions" value="${esc(st.q || '')}" autocomplete="off">` : ''}
    <div class="fl-list">
      ${shown.map((f) => `
        <button class="card fl-item" data-fl="open" data-id="${esc(f.id)}">
          <span class="ico">${filesIcon}</span>
          <span class="nm">${esc(f.name)}</span>
          <span class="count">${f.points.length}</span>
          <span class="meta">${esc(SOURCES[f.source] || 'Imported')} · ${esc(when(f.added))} · ${plural(f.points.length, 'point')}</span>
        </button>`).join('')}
    </div>
    ${!all.length ? '<div class="panel"><p class="muted" style="margin:0">No files yet. Import a CSV or collector file from this device, Google Drive or the Android share menu and it will show up here.</p></div>' : ''}
    ${all.length && !shown.length ? '<p class="muted">No files match that search.</p>' : ''}
  </div>`;
}

function fileHTML(j, f, st) {
  const cd = j.coordDecimals ?? 3;
  const confirm = st.confirmDelete === f.id;
  return `
  <div class="stack" id="files-view">
    <div><button class="ghost" data-fl="back">‹ All files</button></div>
    <div><div class="eyebrow">File</div><h1 style="word-break:break-all;text-transform:none;font-family:var(--f-data)">${esc(f.name)}</h1>
      <p class="small muted" style="margin:4px 0 0">${esc(SOURCES[f.source] || 'Imported')} · ${esc(when(f.added))} · ${plural(f.points.length, 'point')} · ${j.units === 'm' ? 'meters' : 'feet'}</p></div>
    <div class="panel stack">
      <div class="fl-actions">
        <button data-fl="csv">Download CSV</button>
        ${f.points.length ? '<button data-fl="kmz">Save KMZ</button>' : ''}
        <button data-fl="copy">Copy into Points list</button>
        <button class="ghost" data-fl="rename">Rename</button>
        ${confirm ? '<button class="danger" data-fl="delete-yes">Yes, delete this file</button><button class="ghost" data-fl="delete-no">Keep it</button>' : '<button class="ghost" data-fl="delete">Delete</button>'}
      </div>
      ${st.renaming === f.id ? `<div class="row"><input id="fl-name" value="${esc(f.name)}" style="flex:1"><button class="primary" data-fl="rename-save">Save name</button></div>` : ''}
    </div>
    <div class="panel stack">
      ${f.points.length ? `<div class="scroll"><table>
        <thead><tr><th>Point</th><th class="n">Northing</th><th class="n">Easting</th><th class="n">Elev</th><th>Description</th></tr></thead>
        <tbody>${f.points.map((p) => `<tr><td class="t">${esc(p.name)}</td><td class="n">${fx(p.n, cd)}</td><td class="n">${fx(p.e, cd)}</td><td class="n">${fx(p.z, cd)}</td><td class="t">${esc(p.desc)}</td></tr>`).join('')}</tbody>
      </table></div>` : '<p class="muted" style="margin:0">This file has no points.</p>'}
    </div>
  </div>`;
}

function wire($main, ctx) {
  const root = $main.querySelector('#files-view');
  const st = ctx.state, j = ctx.job;
  const again = () => renderFiles($main, ctx);
  const cur = () => j.files.find((f) => f.id === st.open);

  root.querySelector('#fl-search')?.addEventListener('input', (e) => { st.q = e.target.value; st.focusSearch = true; again(); });

  root.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-fl]');
    if (!b) return;
    const f = cur();
    switch (b.dataset.fl) {
      case 'import': ctx.importFile(); return;
      case 'open': Object.assign(st, { open: b.dataset.id, renaming: '', confirmDelete: '' }); again(); window.scrollTo?.(0, 0); return;
      case 'back': Object.assign(st, { open: '', renaming: '', confirmDelete: '' }); again(); return;
      case 'csv': if (f) ctx.offerFile(/\.csv$/i.test(f.name) ? f.name : `${f.name.replace(/\.[a-z0-9]{1,5}$/i, '')}.csv`, pointsToCSV(f.points, j.coordDecimals ?? 3), 'text/csv'); return;
      case 'kmz': if (f) ctx.saveKmz(f); return;
      case 'copy': if (f) { const r = ctx.copyToPoints(f.points, f.name); ctx.toast(`Points list: ${r.added} added, ${r.replaced} updated`); } return;
      case 'rename': st.renaming = st.renaming === f?.id ? '' : f?.id; again(); root.ownerDocument.getElementById('fl-name')?.select(); return;
      case 'rename-save': {
        const v = root.querySelector('#fl-name')?.value.trim();
        if (f && v) { f.name = v; ctx.save(); }
        st.renaming = ''; again(); return;
      }
      case 'delete': st.confirmDelete = f?.id; again(); return;
      case 'delete-no': st.confirmDelete = ''; again(); return;
      case 'delete-yes':
        if (f) { j.files = j.files.filter((x) => x.id !== f.id); ctx.save(); ctx.toast(`Deleted ${f.name}`); }
        Object.assign(st, { open: '', confirmDelete: '' }); again(); return;
      default:
    }
  });
}
