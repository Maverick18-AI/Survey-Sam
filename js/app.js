import * as store from './store.js';
import { computeTraverse, TraverseError, pointsToCSV, parsePNEZD } from './traverse.js';
import {
  parseAngle, parseDirection, formatDMS, formatDirection, formatSeconds, toDDMMSS, formatBearing, bearingParts, norm360,
} from './angles.js';
import { computeLevel, LevelError, ORDERS, levelBook, isTurningPoint } from './level.js';
import { computeStructure, pipeRuns, feetInches, parseMeasure, STRUCTURE_TYPES, SYSTEMS, structureLabel, sheetSystem, migrateSewer } from './sewer.js';
import { NOTE_CHIPS, notesToText, tieGeometry, tieSheetText, parseTieDirection, resolveTie, tieDirText, tieCheckText } from './notes.js';
import * as photos from './photos.js';
import { fixed, signed } from './num.js';
import { inverse, forward, intersectDirDir, intersectDistDist, intersectDirDist } from './cogo.js';
import { PAPERS, reportPDF } from './sheet.js';
import { leastSquaresTraverse, LSQ_DEFAULTS } from './lsq.js';
import { traverseReport, levelReport, sewerReport, tieReport, notesReport, pointsReport, photosReport, monumentsReport, pdfName } from './reports.js';
import { photosToCSV } from './photo-log.js';
import { renderPipes } from './pipes-view.js';
import { renderWeather, weatherIcon } from './weather-view.js';
import { renderCurves, curvePdf } from './curves-view.js';
import { renderLineOffsets, lineOffsetPdf, offsetIcon } from './offset-view.js';
import { renderSettings } from './settings-view.js';
import { renderGrade, gradePdf } from './grade-view.js';
import { renderLayout, layoutPdf, layoutIcon } from './layout-view.js';
import { renderImport } from './import-view.js';
import { renderFiles, filesIcon } from './files-view.js';
import { openKmzDialog } from './kmz-view.js';
import { renderMonuments, monumentsIcon } from './monuments-view.js';
import { makeFile, allPoints, findPoint } from './files.js';
import { startJob, hasWork, workSummary, jobTitle, sortJobs, filterJobs } from './jobs.js';
import { makeBundle } from './bundle.js';
import { GROUPS, groupCounts, filterPoints, sourceLabel, nextPointNumber } from './points.js';
import { stadia, stadiaElevation, StadiaError, STADIA_TIPS, STADIA_DEFAULTS } from './stadia.js';
import { initBackup, mountBackupPanel } from './backup-view.js';
import { orderTiles, moveTile, isDefaultOrder } from './tile-order.js';
import { getFix, cleanFix, parseLatLon, formatLatLon, accuracyText, isRough, mapsUrl, directionsUrl, sourceText, GPS_NOTE } from './geo.js';
import { readExifFile, writeJpegGps } from './exif.js';
import * as liveSheet from './live-sheet.js';
import { changeScreen, dismissLayer, startMotion } from './motion.js';

// ---------- state ----------
const data = store.load();
if (!data.jobs.length) { data.jobs.push(store.exampleJob()); store.save(data); }
const ui = data.ui || (data.ui = {});
// A built-in workspace so every tool works without making a job first
let quick = data.jobs.find((j) => j.quick);
if (!quick) {
  quick = Object.assign(store.newJob('Quick work'), { id: 'quick', quick: true });
  data.jobs.unshift(quick); store.save(data);
}
if (!data.jobs.some((j) => j.id === ui.jobId)) ui.jobId = quick.id;
const inFrame = (() => { try { return window.self !== window.top; } catch { return true; } })();
const $main = document.getElementById('main');
const $crumbs = document.getElementById('crumbs');

const job = () => data.jobs.find((j) => j.id === ui.jobId);
// The job on the Job details screen, which can be one that isn't open
const editJob = () => data.jobs.find((j) => j.id === ui.editId && !j.quick);
const trav = () => job()?.traverses.find((t) => t.id === ui.travId);
const lev = () => job()?.levels?.find((l) => l.id === ui.levId);
const sew = () => migrateSewer(job()?.sewers?.find((x) => x.id === ui.sewId));
const cpt2 = () => job()?.ties?.find((x) => x.id === ui.tieId);
// Jobs saved before level runs existed
data.jobs.forEach((j) => { if (!Array.isArray(j.levels)) j.levels = []; if (!Array.isArray(j.sewers)) j.sewers = []; j.sewers.forEach(migrateSewer); for (const k of ['notes', 'ties', 'photos', 'monuments']) if (!Array.isArray(j[k])) j[k] = []; });

let saveTimer = null;
function persist(now = false) {
  clearTimeout(saveTimer);
  if (now) store.save(data); else saveTimer = setTimeout(() => store.save(data), 250);
}

// ---------- helpers ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fx = (v, d = 3) => fixed(v, d);
const fxs = (v, d = 3) => signed(v, d);
const unit = (j) => (j.units === 'm' ? 'm' : 'ft');
const dirLabel = (j) => (j.dirMode === 'azimuth' ? 'Azimuth' : 'Bearing');
const fmtDir = (j, az) => formatDirection(az, j.dirMode, j.secDecimals);
const num = (v) => (v === '' || v == null ? NaN : Number(String(v).replace(/,/g, '')));

function areaText(j, a) {
  if (!Number.isFinite(a)) return '—';
  if (j.units === 'm') return `${fixed(a, 1)} m² · ${fixed(a / 10000, 4)} ha`;
  return `${fixed(a, 0)} sq ft · ${fixed(a / 43560, 4)} ac`;
}

function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => dismissLayer(t), 2200);
}

async function copyText(text, label = 'Copied') {
  try { await navigator.clipboard.writeText(text); toast(label); }
  catch { showText('Copy this text', text); }
}

/** Give the viewer a file: a real download when possible, otherwise text they can copy. */
function offerFile(name, text, mime = 'text/plain') {
  if (!inFrame) {
    try {
      const url = URL.createObjectURL(new Blob([text], { type: mime }));
      const a = Object.assign(document.createElement('a'), { href: url, download: name });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      toast(`Saved ${name}`);
      return;
    } catch { /* fall through */ }
  }
  showText(name, text);
}

function showText(title, text) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-back';
  wrap.innerHTML = `<div class="panel stack" style="width:min(640px,100%);max-height:90vh;overflow:auto">
    <div class="row between"><h3>${esc(title)}</h3><button class="ghost icon-btn" data-x aria-label="Close">✕</button></div>
    <p class="small muted" style="margin:0">Select all and copy, then paste it into a file or email.</p>
    <textarea id="share-text" readonly style="min-height:240px">${esc(text)}</textarea>
    <div class="row"><button class="primary" data-copy>Copy</button><button data-x>Close</button></div></div>`;
  document.body.appendChild(wrap);
  const ta = wrap.querySelector('textarea');
  ta.focus(); ta.select();
  wrap.addEventListener('click', async (e) => {
    if (e.target === wrap || e.target.closest('[data-x]')) dismissLayer(wrap);
    if (e.target.closest('[data-copy]')) {
      try { await navigator.clipboard.writeText(text); toast('Copied'); } catch { ta.select(); }
    }
  });
}

function seg(name, value, options) {
  return `<div class="seg" role="group">${options.map(([v, label]) =>
    `<button type="button" data-seg="${name}" data-val="${v}" aria-pressed="${v === value}">${esc(label)}</button>`).join('')}</div>`;
}

const icons = {
  grip: `<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><g fill="currentColor"><circle cx="7" cy="5" r="1.6"/><circle cx="13" cy="5" r="1.6"/><circle cx="7" cy="10" r="1.6"/><circle cx="13" cy="10" r="1.6"/><circle cx="7" cy="15" r="1.6"/><circle cx="13" cy="15" r="1.6"/></g></svg>`,
  soon: `<svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><rect x="5" y="4" width="18" height="21" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9 10h10M9 15h10M9 20h6" stroke="currentColor" stroke-width="2"/></svg>`,
};

// ---------- PDF export ----------
/** Describe the current tool's results as a printable report, or null if there is nothing to print. */
function pdfReport(kind, narrow) {
  const j = job(), date = new Date(), o = { narrow, date };
  switch (kind) {
    case 'trav': return lastResult && trav() ? [traverseReport(j, trav(), { r: lastResult, raw: lastRaw, ls: lastLs }, o), pdfName('traverse', trav().name)] : null;
    case 'lev': return lastLevel && lev() ? [levelReport(j, lev(), lastLevel, o), pdfName('level', lev().name)] : null;
    case 'sew': return sew() ? [sewerReport(j, sew(), reduceSewer(), o), pdfName('measure_down', sew().name)] : null;
    case 'tie': return cpt2() ? [tieReport(j, cpt2(), o), pdfName('control', cpt2().name)] : null;
    case 'notes': return [notesReport(j, j.notes, o), pdfName('field_notes', date.toISOString().slice(0, 10))];
    case 'pts': return [pointsReport(j, o), pdfName('points', j.quick ? '' : j.name)];
    case 'photos': return [photosReport(j, j.photos, o), pdfName('photo_log', j.quick ? date.toISOString().slice(0, 10) : j.name)];
    case 'mon': return (j.monuments || []).length ? [monumentsReport(j, o), pdfName('monuments', j.quick ? date.toISOString().slice(0, 10) : j.name)] : null;
    case 'curve': return curvePdf(j, ui.curves, o);
    case 'offset': return lineOffsetPdf(j, ui.offset, o);
    case 'grade': return gradePdf(j, ui.grade, o);
    case 'layout': return layoutPdf(j, o);
    default: return null;
  }
}

function openPdfDialog(kind) {
  if (!pdfReport(kind, false)) { toast('Fix the input first: there are no results to print yet'); return; }
  const paper = PAPERS[ui.pdfPaper] ? ui.pdfPaper : 'letter';
  const wrap = document.createElement('div');
  wrap.className = 'modal-back';
  wrap.innerHTML = `<div class="panel stack" role="dialog" aria-modal="true" aria-labelledby="pdf-h" style="width:min(460px,100%)">
    <div class="row between"><h3 id="pdf-h">Save as PDF</h3><button class="ghost icon-btn" data-x aria-label="Close">✕</button></div>
    <fieldset class="stack" style="gap:6px;border:0;padding:0;margin:0"><legend class="small muted" style="margin-bottom:6px">Paper</legend>
      ${Object.entries(PAPERS).map(([k, p]) => `<label class="radio"><input type="radio" name="pdf-paper" value="${k}" ${k === paper ? 'checked' : ''}><span>${esc(p.label)}</span></label>`).join('')}
    </fieldset>
    <label class="radio"><input type="checkbox" id="pdf-duplex" ${ui.pdfDuplex ?? true ? 'checked' : ''}><span>Two-sided: if the last sheet has no back, add a lined notes page</span></label>
    <p class="hint" style="margin:0" id="pdf-hint"></p>
    <div class="row"><button class="primary" data-go>Save PDF</button><button data-x>Cancel</button></div>
  </div>`;
  document.body.appendChild(wrap);
  const hint = wrap.querySelector('#pdf-hint');
  const sel = () => wrap.querySelector('input[name="pdf-paper"]:checked')?.value || 'letter';
  const showHint = () => {
    hint.textContent = {
      letter: 'Every page has a blank box in the outer top corner for a page number, mirrored on the back side.',
      fieldbook: 'Pages are exactly 4⅞ × 7¼ in. Print at actual size (100%, no fit to page), two-sided, flip on long edge. The wider margin is on the binding side.',
      fieldbookOnLetter: 'For printers that cannot take small paper: each field book page is centered on Letter with cut marks. Print at 100%, two-sided, flip on long edge, then trim.',
    }[sel()];
  };
  showHint();
  wrap.addEventListener('change', showHint);
  const close = () => dismissLayer(wrap);
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap || e.target.closest('[data-x]')) { close(); return; }
    if (!e.target.closest('[data-go]')) return;
    const key = sel();
    const duplex = wrap.querySelector('#pdf-duplex').checked;
    ui.pdfPaper = key; ui.pdfDuplex = duplex; persist();
    const made = pdfReport(kind, key !== 'letter');
    if (!made) { close(); return; }
    const [doc, name] = made;
    try {
      const bytes = reportPDF(doc, key, { evenPages: duplex });
      offerPDF(key === 'letter' ? name : name.replace(/\.pdf$/, '_fieldbook.pdf'), bytes);
    } catch (err) {
      console.error(err);
      toast('Could not make the PDF');
    }
    close();
  });
}

/** Download a PDF (or other file made of bytes), or open it in a new tab when downloads are blocked. */
function offerPDF(name, bytes, mime = 'application/pdf') {
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  if (inFrame) {
    const w = window.open(url, '_blank');
    if (!w) toast('Allow pop-ups to open the file');
  } else {
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    document.body.appendChild(a); a.click(); a.remove();
    toast(`Saved ${name}`);
  }
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** Save points as a KMZ for Google Earth. `file` is the imported file they came from, if any. */
function openKmz(points, name, file) {
  openKmzDialog({ job: job(), points, name, file, save: () => persist(true), toast, offerBytes: offerPDF });
}

// ---------- routing ----------
const VIEWS = ['jobs', 'newjob', 'jobedit', 'job', 'traverse', 'level', 'sewer', 'notes', 'ties', 'photos', 'cogo', 'points', 'pipes', 'curves', 'offset', 'grade', 'import', 'files', 'weather', 'monuments', 'layout', 'settings'];
function go(view) {
  ui.view = view; persist();
  if (location.hash.slice(1) !== view) location.hash = view;
  else render();
}
let shownView = ''; // the screen on the page now, so a change of screen knows which way to slide
window.addEventListener('hashchange', () => { ui.view = location.hash.slice(1); changeScreen(shownView, ui.view || 'job', render); });

function render() {
  let v = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'job';
  if (!job()) ui.jobId = quick.id;
  if (v === 'traverse' && !trav()) v = 'job';
  if (v === 'level' && !lev()) v = 'job';
  if (v === 'sewer' && !sew()) v = 'job';
  ui.view = shownView = v;
  if (v !== 'job') editTiles = false;
  const j = job();
  const crumbs = [];
  if (v !== 'job') crumbs.push(`<a href="#job">Tools</a>`);
  if (v === 'import') crumbs.push(`<a href="#files">File Explorer</a>`);
  if (v === 'jobedit' || v === 'newjob') crumbs.push(`<a href="#jobs">Jobs</a>`);
  if (v === 'jobedit' && !editJob()) v = 'jobs';
  $crumbs.innerHTML = crumbs.join('');
  ({ jobs: viewJobs, newjob: viewNewJob, jobedit: viewJobEdit, job: viewJob, traverse: viewTraverse, level: viewLevel, sewer: viewSewer, notes: viewNotes, ties: viewTies, photos: viewPhotos, cogo: viewCogo, points: viewPoints, pipes: viewPipes, curves: viewCurves, offset: viewOffset, grade: viewGrade, import: viewImport, files: viewFiles, weather: viewWeather, monuments: viewMonuments, layout: viewLayout, settings: viewSettings })[v]();
  document.title = j && !j.quick && v !== 'jobs' ? `${j.name} · Survey Sam` : 'Survey Sam';
}

// ---------- jobs ----------
function viewJobs() {
  const storageNote = store.canPersist() ? '' :
    `<div class="notice">This browser is not letting the app save. Your work stays only until you close the page, so save a backup file below before you leave.</div>`;
  const all = sortJobs(data.jobs.filter((x) => !x.quick || hasWork(x) || x.id === ui.jobId));
  const list = filterJobs(all, ui.jobQ);
  const card = (x) => `
        <div class="card job-card${x.id === ui.jobId ? ' current' : ''}">
          <button class="job-open" data-act="open-job" data-id="${esc(x.id)}">
            <span class="row between"><span class="title">${esc(x.quick ? 'No job' : x.name)}</span>${x.id === ui.jobId ? '<span class="tag">Open now</span>' : x.example ? '<span class="tag">Example</span>' : ''}</span>
            ${x.quick ? '<span class="small muted">Work done without a job</span>' : x.example ? '<span class="small muted">Sample data to try the tools</span>' : `<span class="small muted">${esc([x.client && `No. ${x.client}`, x.clientName, x.location].filter(Boolean).join(' · ') || `Started ${new Date(x.created).toLocaleDateString()}`)}</span>`}
            <span class="small muted">${workSummary(x)}</span>
          </button>
          ${x.quick ? '' : `<button class="ghost small-btn" data-act="edit-job" data-id="${esc(x.id)}" aria-label="Details for ${esc(x.name)}">Details</button>`}
        </div>`;
  $main.innerHTML = `
  <div class="stack">
    <div class="row between">
      <h1>Jobs</h1>
      <button class="primary" data-act="new-job">+ New job</button>
    </div>
    ${storageNote}
    ${all.length > 5 ? `<input id="job-q" type="search" placeholder="Search" aria-label="Search jobs by name, number, client or location" value="${esc(ui.jobQ || '')}" autocomplete="off">` : ''}
    <div class="cards" id="job-list">
      ${list.map(card).join('') || (all.length ? '<p class="muted">No job matches that search.</p>' : '<p class="muted">No jobs yet. Tap New job to start one.</p>')}
    </div>
    ${data.jobs.some((x) => x.example) ? '<div class="row"><button class="ghost small-btn" data-act="del-example">Remove the example job</button></div>' : ''}
    <div id="backup-panel"></div>
  </div>`;
  mountBackupPanel(document.getElementById('backup-panel'));
}

// New job: one short form, then straight back to the tools with the job open.
function viewNewJob() {
  const d = (ui.newJob = ui.newJob || {});
  const cur = job();
  const from = quick && hasWork(quick) ? quick : null;
  d.units = d.units || cur.units; d.dirMode = d.dirMode || cur.dirMode;
  $main.innerHTML = `
  <form class="stack job-form" id="new-job-form" style="max-width:640px" autocomplete="off">
    <h1>New job</h1>
    <div class="panel stack">
      <div class="grid2">
        <label>Job name<input id="nj-name" data-nj="name" value="${esc(d.name || '')}" enterkeyhint="next"></label>
        <label>Job number<input id="nj-number" data-nj="number" value="${esc(d.number || '')}" enterkeyhint="next"></label>
        <label>Client <span class="hint">optional</span><input id="nj-client" data-nj="clientName" value="${esc(d.clientName || '')}" enterkeyhint="next"></label>
        <label>Location <span class="hint">optional</span><input id="nj-loc" data-nj="location" value="${esc(d.location || '')}" enterkeyhint="done"></label>
      </div>
      <div class="row" style="gap:20px">
        <div class="stack" style="gap:4px"><span class="eyebrow">Units</span>${seg('units', d.units, [['ft', 'Feet'], ['m', 'Meters']])}</div>
        <div class="stack" style="gap:4px"><span class="eyebrow">Directions</span>${seg('dirMode', d.dirMode, [['bearing', 'Bearings'], ['azimuth', 'Azimuths']])}</div>
      </div>
      ${from ? `<label class="gps-toggle"><input type="checkbox" id="nj-move" ${d.move === false ? '' : 'checked'}> Move my work without a job into it <span class="small muted">(${workSummary(from)})</span></label>` : ''}
    </div>
    <div class="row"><button class="primary" type="submit">Start job</button><a class="btn-link" href="#jobs">Cancel</a></div>
  </form>`;
  document.getElementById('nj-name').focus();
}

function createJobFromForm() {
  const d = ui.newJob || {};
  if (!String(d.name || '').trim() && !String(d.number || '').trim()) { toast('Type a job name or number'); document.getElementById('nj-name')?.focus(); return; }
  const move = document.getElementById('nj-move')?.checked && hasWork(quick);
  const nj = startJob(d, move ? quick : null);
  data.jobs.splice(1, 0, nj); ui.jobId = nj.id; delete ui.newJob; persist(true);
  go('job'); toast(`${jobTitle(nj)} is open`);
}

// Job details: name, number, client, location, a file of just this job, and delete.
function viewJobEdit() {
  const j = editJob();
  $main.innerHTML = `
  <div class="stack" style="max-width:640px">
    <div><div class="eyebrow">Job details</div><h1>${esc(j.name)}</h1></div>
    <div class="panel stack">
      <div class="grid2">
        <label>Job name<input id="job-name" data-job="name" value="${esc(j.name)}"></label>
        <label>Job number<input id="job-client" data-job="client" value="${esc(j.client)}"></label>
        <label>Client<input id="job-cname" data-job="clientName" value="${esc(j.clientName || '')}"></label>
        <label>Location<input id="job-loc" data-job="location" value="${esc(j.location || '')}"></label>
      </div>
      <p class="small muted" style="margin:0">Started ${new Date(j.created).toLocaleDateString()} · ${workSummary(j, 10)}</p>
    </div>
    <div class="row">
      ${j.id === ui.jobId ? '<a class="btn primary" href="#job">Go to tools</a>' : `<button class="primary" data-act="open-job" data-id="${esc(j.id)}">Open this job</button>`}
      <button data-act="job-file">Save job file</button>
    </div>
    <p class="hint" style="margin:0">A job file holds this job and its photos. Open it on another phone or computer with Restore from a backup file on the Jobs screen.</p>
    <div class="panel row between">
      <span class="small muted">Delete this job and everything in it from this device.</span>
      <span id="del-job"><button class="danger" data-act="ask-del-job">Delete job</button></span>
    </div>
  </div>`;
}

// ---------- pipe reference (js/pipes-view.js) ----------
function viewPipes() {
  renderPipes($main, { units: unit(job()), state: (ui.pipes = ui.pipes || {}), save: () => persist() });
}

// ---------- temperature and pressure for the total station (js/weather-view.js) ----------
function viewWeather() {
  renderWeather($main, { units: unit(job()), state: (ui.weather = ui.weather || {}), save: () => persist(), toast });
}

// ---------- grade and cut/fill staking (js/grade-view.js) ----------
function viewGrade() {
  renderGrade($main, { job: job(), state: (ui.grade = ui.grade || {}), save: () => persist(), toast, copy: copyText });
}

// ---------- daily layout notes (js/layout-view.js) ----------
function viewLayout() {
  renderLayout($main, { job: job(), save: (now) => persist(now), toast, copy: copyText });
}

// ---------- data collector import (js/import-view.js) ----------
function viewImport() {
  renderImport($main, {
    job: job(), toast, saveFile,
    newTraverse: store.newTraverse, newLevel: store.newLevel,
    addTraverse: (t) => { job().traverses.push(t); ui.travId = t.id; persist(true); go('traverse'); },
    addLevel: (l) => { job().levels.push(l); ui.levId = l.id; persist(true); go('level'); },
  });
}

// ---------- imported files (js/files-view.js) ----------
const filesState = {}; // which file is open; not saved, so the tile always opens the list
function saveFile(rec) {
  const j = job();
  j.files = j.files || [];
  const f = makeFile({ ...rec, id: store.uid(), files: j.files });
  j.files.push(f);
  persist(true);
  Object.assign(filesState, { open: f.id, q: '' });
  go('files');
  return f;
}
function viewFiles() {
  renderFiles($main, {
    job: job(), state: filesState, save: () => persist(true), toast, offerFile,
    saveKmz: (f) => openKmz(f.points, f.name.replace(/\.[a-z0-9]{1,5}$/i, ''), f.id),
    copyToPoints: (pts, from) => upsertPoints(pts.map((p) => ({ ...p, src: 'file', from }))), importFile: () => go('import'),
  });
}

// ---------- boundary monument notes (js/monuments-view.js) ----------
function viewMonuments() {
  renderMonuments($main, {
    job: job(), state: ui, save: (now) => persist(now), toast, offerFile, inFrame,
    openPdf: () => openPdfDialog('mon'),
    addPhotos: async (files, o) => {
      const r = await savePhotoFiles(files, o);
      const missing = r.added.length - r.fromPhoto - r.needFix;
      if (missing) toast(`${missing === 1 ? 'That photo has' : `${missing} photos have`} no location in ${missing === 1 ? 'it' : 'them'}. Use your location or type it.`);
      return r.added;
    },
    showPhoto, loadThumbs, isLocating: (id) => locating.has(id), getFix, findPoint, allPoints,
  });
}

// ---------- curves (js/curves-view.js) ----------
function viewCurves() {
  renderCurves($main, { job: job(), state: (ui.curves = ui.curves || {}), save: () => persist() });
}

// ---------- settings (js/settings-view.js) ----------
function viewSettings() { renderSettings($main, { toast }); }

// ---------- line offsets (js/offset-view.js) ----------
function viewOffset() {
  renderLineOffsets($main, { job: job(), state: (ui.offset = ui.offset || {}), save: () => persist(), toast, addPoints: upsertPoints, offerFile, inFrame });
}

// ---------- home: tools first ----------
let editTiles = false; // "Edit order" mode for the tool tiles; not saved, so the app always opens ready to use
let homeTiles = []; // default tile keys, set each time the home screen draws
function viewJob() {
  const j = job();
  const work = [
    ...j.traverses.map((t) => {
      let sub = 'Not finished';
      try { const r = computeTraverse(t); sub = `Precision ${precisionText(r.precision)} · ${r.courses.length} courses`; } catch {}
      return { act: 'open-trav', id: t.id, title: t.name, kind: 'Traverse', sub };
    }),
    ...j.levels.map((l) => {
      let sub = 'Not finished';
      try { const r = computeLevel({ ...l, units: j.units }); sub = Number.isFinite(r.misclosure) ? `Misclosure ${fxs(r.misclosure, 3)} ${unit(j)}${r.pass == null ? '' : r.pass ? ' · within allowable' : ' · over allowable'}` : `${r.rows.length} readings`; } catch {}
      return { act: 'open-lev', id: l.id, title: l.name, kind: 'Level run', sub };
    }),
    ...j.sewers.map((x) => ({ act: 'open-sew', id: x.id, title: x.name, kind: 'Sewer', sub: `${x.structures.length} structure${x.structures.length === 1 ? '' : 's'}` })),
  ].reverse();
  // Tool card subtext reads in Title Case: each word's first letter is raised and the rest is left alone, so CSV, RCP and BS / FS keep their caps.
  const titleCase = (s) => s.replace(/(^|[\s/(-])([a-z])/g, (m, a, b) => a + b.toUpperCase());
  // Each tile is keyed by its screen (or its action for the "new" tools) so a saved order survives renames.
  const tool = (act, view, icon, title, sub) => ({
    key: view || act, title,
    html: `<button class="card tool" data-act="${act}" ${view ? `data-view="${view}"` : ''}><span class="ico">${icon}</span><span><span class="title">${title}</span><br><span class="small muted">${titleCase(sub)}</span></span></button>`,
    edit: `<div class="card tool editing" data-key="${view || act}"><span class="drag" aria-hidden="true" title="Drag to move">${icons.grip}</span><span class="ico">${icon}</span><span class="title">${title}</span>
      <span class="moves"><button type="button" class="ghost" data-act="tile-up" data-key="${view || act}" aria-label="Move ${title} up">▲</button><button type="button" class="ghost" data-act="tile-down" data-key="${view || act}" aria-label="Move ${title} down">▼</button></span></div>`,
  });
  // Tool tiles show a rendered 3D picture (img/tool-*.webp, 192px, made in Blender; see docs/tool-icons.md).
  const pic = (n) => `<img src="img/tool-${n}.webp" alt="" width="64" height="64" decoding="async">`;
  const tools = [
    tool('new-trav', '', pic('trav'), 'Traverse', 'Closure, precision, compass rule, coordinates and area'),
    tool('new-lev', '', pic('level'), 'Level run', 'BS / FS book, elevations, misclosure and adjustment'),
    tool('new-sew', '', pic('sewer'), 'Sewer measure down', 'Rim to invert, depths, pipe slopes and flow'),
    tool('nav', 'cogo', pic('cogo'), 'COGO', 'Inverse, point by direction, intersections, angles, stadia'),
    tool('nav', 'offset', offsetIcon, 'Line offsets', 'Points left or right of a line, each offset with its own elevation'),
    tool('nav', 'curves', pic('curves'), 'Curves', 'Horizontal and vertical curves, stakeout deflections'),
    tool('nav', 'points', pic('points'), 'Points', `${j.points.length} in this job · key in, measured, COGO`),
    tool('nav', 'layout', layoutIcon, 'Daily field notes (construction layout)', `${(j.layouts || []).length} day${(j.layouts || []).length === 1 ? '' : 's'} · what was staked out each day`),
    tool('nav', 'notes', pic('notes'), 'Topographical daily field notes', `${j.notes.length} note${j.notes.length === 1 ? '' : 's'} · time-stamped log`),
    tool('nav', 'ties', pic('ties'), 'Control ties', `${j.ties.length} point${j.ties.length === 1 ? '' : 's'} · ties and sketch`),
    tool('nav', 'monuments', monumentsIcon, 'Boundary notes', `${(j.monuments || []).length} monument${(j.monuments || []).length === 1 ? '' : 's'} · photo, description, matched shot`),
    tool('nav', 'photos', pic('photos'), 'Site photos', `${j.photos.length} photo${j.photos.length === 1 ? '' : 's'} · caption and tag`),
    tool('nav', 'grade', pic('grade'), 'Grade and cut/fill', `${(j.grades || []).length} sheet${(j.grades || []).length === 1 ? '' : 's'} · stakes, offsets, lath marks`),
  ];
  // Reference sheets sit in their own section under the tools. They aren't in the tile order,
  // so a saved order that still lists 'pipes' or 'files' simply drops it (orderTiles ignores unknown keys).
  const refs = [
    tool('nav', 'pipes', pic('pipes'), 'Pipe sizes and types', 'RCP, VCP, PVC, corrugated plastic and metal, steel'),
    tool('nav', 'weather', weatherIcon, 'Temperature and pressure', 'Conditions here now for the total station, PPM'),
    tool('nav', 'files', filesIcon, 'File Explorer', `${(j.files || []).length} imported file${(j.files || []).length === 1 ? '' : 's'} · CSV and collector files`),
  ];
  const defaults = homeTiles = tools.map((t) => t.key);
  const byKey = Object.fromEntries(tools.map((t) => [t.key, t]));
  const order = orderTiles(defaults, ui.tileOrder);
  $main.innerHTML = `
  <div class="stack">
    <div class="home-band">
      <div><h1>Tools</h1>
        <p class="sub">${j.quick ? 'No job open' : `Job <b>${esc(jobTitle(j))}</b>`}</p></div>
      <div class="row job-btns">${j.quick
        ? '<button class="primary" data-act="new-job">+ New job</button><a class="btn band-btn" href="#jobs">Open job</a>'
        : `<a class="btn band-btn" href="#jobs">Switch</a><button class="band-btn" data-act="edit-job" data-id="${esc(j.id)}">Details</button>`}</div>
    </div>
    <div class="row between tools-head">
      <span class="small muted">${editTiles ? 'Drag a tile by its handle, or use the arrows. The order is saved on this device.' : ''}</span>
      <span class="row" style="gap:8px">${editTiles
        ? `${isDefaultOrder(order, defaults) ? '' : '<button class="ghost" data-act="tiles-reset">Reset to default</button>'}<button class="primary" data-act="tiles-done">Done</button>`
        : '<a class="btn ghost small-btn" href="#settings">Settings</a><button class="ghost small-btn" data-act="tiles-edit">Edit order</button>'}</span>
    </div>
    <div class="tools${editTiles ? ' editing' : ''}" id="tools">
      ${order.map((k) => (editTiles ? byKey[k].edit : byKey[k].html)).join('\n      ')}
    </div>
    ${editTiles ? '<div class="row" style="justify-content:flex-end"><button class="primary" data-act="tiles-done">Done</button></div>' : `
    <section class="stack" aria-labelledby="ref-h">
      <h2 id="ref-h" style="text-transform:uppercase;letter-spacing:.02em">Reference</h2>
      <div class="tools">
        ${refs.map((r) => r.html).join('\n        ')}
      </div>
    </section>`}


    <div class="panel row" style="gap:20px">
      <div class="stack" style="gap:4px"><span class="eyebrow">Units</span>${seg('units', j.units, [['ft', 'Feet'], ['m', 'Meters']])}</div>
      <div class="stack" style="gap:4px"><span class="eyebrow">Directions</span>${seg('dirMode', j.dirMode, [['bearing', 'Bearings'], ['azimuth', 'Azimuths']])}</div>
      <label style="width:150px">Seconds shown<select id="job-sec" data-job="secDecimals">${[0, 1, 2].map((d) => `<option value="${d}" ${j.secDecimals === d ? 'selected' : ''}>${d === 0 ? 'Whole (15")' : d === 1 ? 'Tenths (15.2")' : 'Hundredths'}</option>`).join('')}</select></label>
      <label style="width:150px">Coordinate decimals<select id="job-cd" data-job="coordDecimals">${[2, 3, 4].map((d) => `<option value="${d}" ${j.coordDecimals === d ? 'selected' : ''}>${d} places</option>`).join('')}</select></label>
    </div>

    ${work.length ? `<div class="stack">
      <h2>Recent work</h2>
      <div class="cards">${work.map((w) => `<button class="card" data-act="${w.act}" data-id="${esc(w.id)}">
        <span class="row between"><span class="title">${esc(w.title)}</span><span class="tag">${w.kind}</span></span>
        <span class="small muted">${esc(w.sub)}</span></button>`).join('')}</div>
    </div>` : ''}

  </div>`;
  if (editTiles) wireTileDrag(document.getElementById('tools'), defaults);
}

// Save a new tile order (nothing is stored while it matches the default, so new tools keep their place).
function saveTileOrder(order, defaults) {
  if (isDefaultOrder(order, defaults)) delete ui.tileOrder; else ui.tileOrder = order;
  persist(true);
}

// Drag to reorder in "Edit order" mode. Pointer events cover mouse, pen and touch alike;
// the handle has touch-action: none so an iPhone drags the tile instead of scrolling the page.
function wireTileDrag(grid, defaults) {
  let drag = null;
  const keys = () => [...grid.querySelectorAll('.tool[data-key]')].map((el) => el.dataset.key);
  grid.addEventListener('pointerdown', (e) => {
    const handle = e.target.closest('.drag');
    if (!handle || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const tile = handle.closest('.tool');
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    drag = { tile, handle, id: e.pointerId, before: keys().join() };
    tile.classList.add('dragging');
  });
  grid.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const over = document.elementFromPoint(e.clientX, e.clientY)?.closest('.tool[data-key]');
    if (over && over !== drag.tile && grid.contains(over)) {
      const tiles = [...grid.children];
      // Moving forward drops after the tile under the finger, moving back drops before it
      grid.insertBefore(drag.tile, tiles.indexOf(over) > tiles.indexOf(drag.tile) ? over.nextSibling : over);
      // Moving the tile in the page drops the pointer capture, so take it back
      try { drag.handle.setPointerCapture(drag.id); } catch {}
    }
    // Keep the page scrolling when a tile is dragged near the top or bottom edge
    const edge = 60;
    if (e.clientY < edge) window.scrollBy(0, -12); else if (e.clientY > window.innerHeight - edge) window.scrollBy(0, 12);
  });
  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag.tile.classList.remove('dragging');
    const changed = keys().join() !== drag.before;
    drag = null;
    if (changed) { saveTileOrder(keys(), defaults); viewJob(); }
  };
  grid.addEventListener('pointerup', end);
  grid.addEventListener('pointercancel', end);
}

const methodName = (m) => ({ interior: 'Interior angles', anglesRight: 'Angles right', directions: 'Bearings / azimuths' }[m] || m);
const precisionText = (p) => (Number.isFinite(p) ? `1:${Math.round(p).toLocaleString()}` : 'Perfect closure');
function precisionClass(p) {
  if (!Number.isFinite(p) || p >= 10000) return ['good', 'Good'];
  if (p >= 5000) return ['warn', 'Fair'];
  return ['bad', 'Poor'];
}

// ---------- traverse ----------
function viewTraverse() {
  const j = job(), t = trav();
  const angleCol = t.method !== 'directions';
  const isLoop = t.kind === 'loop';
  const names = [t.startName || '1', ...t.rows.map((r) => r.to)];
  const angleHead = t.method === 'interior' ? 'Interior angle' : 'Angle right';

  $main.innerHTML = `
  <div class="split">
    <div class="stack">
      <div class="row between">
        <div style="min-width:0;flex:1"><div class="eyebrow">Traverse</div>
          <input id="t-name" data-t="name" value="${esc(t.name)}" aria-label="Traverse name" style="font-family:var(--f-display);font-size:1.6rem;font-weight:700;background:transparent;border-color:transparent;padding-left:0">
        </div>
        ${liveSheet.sheetJumpButton()}
      </div>

      <div class="panel stack">
        <h3>Setup</h3>
        <div class="row">${seg('kind', t.kind, [['loop', 'Closed loop'], ['connecting', 'Connecting']])}</div>
        <div class="row">${seg('method', t.method, [...(isLoop ? [['interior', 'Interior angles']] : []), ['anglesRight', 'Angles right'], ['directions', `${dirLabel(j)}s`]])}</div>
        ${t.method === 'interior' ? `<div class="row"><span class="small muted">Direction of travel around the figure</span>${seg('turn', t.turn, [['cw', 'Clockwise'], ['ccw', 'Counterclockwise']])}</div>
          <p class="hint" style="margin:0">Clockwise means the inside of the figure is on your right as you go. A wrong setting draws a mirror image that still closes, so check the sketch.</p>` : ''}

        <div class="grid3">
          <label>Start point<input id="t-sname" data-t="startName" value="${esc(t.startName)}"></label>
          <label>Northing<input id="t-sn" class="num" inputmode="decimal" data-t="startN" value="${esc(t.startN)}"></label>
          <label>Easting<input id="t-se" class="num" inputmode="decimal" data-t="startE" value="${esc(t.startE)}"></label>
        </div>
        ${t.method === 'interior' ? `<label>${dirLabel(j)} of first course (${esc(names[0])} to ${esc(names[1] || '2')})<input id="t-first" class="num" data-t="firstDir" value="${esc(t.firstDir)}" autocapitalize="characters"></label>` : ''}
        ${t.method === 'anglesRight' ? `<label>${dirLabel(j)} from start to backsight<input id="t-bs" class="num" data-t="bsDir" value="${esc(t.bsDir)}" autocapitalize="characters"></label>` : ''}
        ${!isLoop ? `<div class="grid3">
          <label>Closing point<input id="t-ename" data-t="endName" value="${esc(t.endName)}"></label>
          <label>Northing<input id="t-en" class="num" inputmode="decimal" data-t="endN" value="${esc(t.endN)}"></label>
          <label>Easting<input id="t-ee" class="num" inputmode="decimal" data-t="endE" value="${esc(t.endE)}"></label>
        </div>` : ''}
        ${t.method === 'anglesRight' && isLoop ? `<label>Closing angle at start, from last station to backsight <span class="hint">Optional. Gives the angular check.</span><input id="t-ca" class="num" inputmode="decimal" data-t="closeAngle" value="${esc(t.closeAngle)}"></label>` : ''}
        ${t.method === 'anglesRight' && !isLoop ? `<div class="grid2">
          <label>Closing angle at end point <span class="hint">Optional</span><input id="t-ca" class="num" inputmode="decimal" data-t="closeAngle" value="${esc(t.closeAngle)}"></label>
          <label>Known ${dirLabel(j).toLowerCase()} to closing foresight<input id="t-cd" class="num" data-t="closeDir" value="${esc(t.closeDir)}" autocapitalize="characters"></label>
        </div>` : ''}
        <p class="hint" style="margin:0">Type angles as 45.3015 for 45°30'15", or with spaces: 45 30 15. Bearings like N45.3015E.</p>
      </div>

      <div class="panel stack">
        <div class="row between"><h3>Courses</h3><span class="small muted">Distances in ${unit(j)}, horizontal</span></div>
        <div class="scroll">
          <table class="entry">
            <thead><tr><th>#</th><th>From</th><th>To</th>${angleCol ? `<th>${angleHead} at From</th>` : `<th>${dirLabel(j)}</th>`}<th>Distance</th><th></th></tr></thead>
            <tbody>
              ${t.rows.map((r, i) => {
                const lastLoop = isLoop && i === t.rows.length - 1;
                return `<tr>
                  <td class="idx">${i + 1}</td>
                  <td class="t muted">${esc(names[i])}</td>
                  <td><input id="r${i}-to" class="w-name" data-row="${i}" data-f="to" value="${esc(lastLoop ? t.startName : r.to)}" ${lastLoop ? 'readonly title="A loop closes on the start point"' : ''}></td>
                  ${angleCol
                    ? `<td><input id="r${i}-a" class="w-ang" inputmode="decimal" data-row="${i}" data-f="angle" value="${esc(r.angle)}" placeholder="${i === 0 && t.method === 'interior' ? 'check only' : ''}"></td>`
                    : `<td><input id="r${i}-d" class="w-ang" data-row="${i}" data-f="dir" value="${esc(r.dir)}" autocapitalize="characters"></td>`}
                  <td><input id="r${i}-dist" class="w-dist" inputmode="decimal" data-row="${i}" data-f="dist" value="${esc(r.dist)}"></td>
                  <td><button class="ghost icon-btn" data-act="del-row" data-i="${i}" aria-label="Remove course ${i + 1}">✕</button></td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
        <div class="row">
          <button data-act="add-row">+ Add course</button>
          <span class="spacer"></span>
          <span class="small muted">Adjustment</span>${seg('adjust', t.adjust, [['lsq', 'Least squares'], ['compass', 'Compass rule'], ['none', 'None']])}
        </div>
        ${t.adjust === 'lsq' ? `<div class="grid3">
          <label>Angle std. error (″)<input id="t-sa" class="num" inputmode="decimal" data-t="sigmaAngle" value="${esc(t.sigmaAngle)}" placeholder="${LSQ_DEFAULTS.sigmaAngle}"></label>
          <label>Distance std. error (${unit(j)})<input id="t-sd" class="num" inputmode="decimal" data-t="sigmaDist" value="${esc(t.sigmaDist)}" placeholder="${LSQ_DEFAULTS.sigmaDist[unit(j)]}"></label>
          <label>Plus ppm<input id="t-ppm" class="num" inputmode="decimal" data-t="ppm" value="${esc(t.ppm)}" placeholder="${LSQ_DEFAULTS.ppm}"></label>
        </div>
        <p class="hint" style="margin:0">Least squares weights each measurement by these standard errors, from your instrument's specs. Every angle and distance shares the misclosure by how good it is.</p>` : ''}
        ${t.method === 'interior' ? `<p class="hint" style="margin:0">Course 1's angle is the interior angle at ${esc(names[0])}. It is only used to check the angle sum.</p>` : ''}
      </div>
      <div class="row no-print">
        <button class="danger ghost" data-act="ask-del-trav" id="del-trav">Delete traverse</button>
      </div>
    </div>
    <div class="sticky" id="results"></div>
  </div>`;
  renderResults();
}

let lastResult = null, lastRaw = null, lastLs = null;
const lsqOpts = (j, t) => ({ sigmaAngle: t.sigmaAngle, sigmaDist: t.sigmaDist, ppm: t.ppm, units: unit(j) });
/** Coordinates from the adjustment the traverse is set to. */
function adjustedPoints() {
  const t = trav();
  if (t?.adjust === 'lsq' && lastLs) return lastLs.points;
  return lastResult ? lastResult.points : [];
}

function renderResults() {
  const j = job(), t = trav();
  const el = document.getElementById('results');
  if (!el) return;
  const mode = t.adjust === 'lsq' ? 'lsq' : t.adjust === 'none' ? 'none' : 'compass';
  let r, raw, ls = null, lsErr = '';
  try {
    r = computeTraverse(t);
    raw = computeTraverse({ ...t, adjust: 'none', balanceAngles: false });
    if (mode === 'lsq') {
      try { ls = leastSquaresTraverse(t, lsqOpts(j, t)); } catch (e) { lsErr = e instanceof TraverseError ? e.message : 'The least squares adjustment could not be solved.'; }
    }
  } catch (e) {
    lastResult = lastRaw = lastLs = null;
    el.innerHTML = `${travSheetHTML(null)}<div class="panel stack"><h3>Results</h3><div class="notice">${esc(e instanceof TraverseError ? e.message : 'Something in the input could not be read. Check the highlighted fields.')}</div></div>`;
    liveSheet.flashSheet(el, `trav:${ui.travId}`);
    flagInvalid();
    return;
  }
  lastResult = r; lastRaw = raw; lastLs = ls;
  flagInvalid();
  const cd = j.coordDecimals ?? 3;
  const [pc, pl] = precisionClass(r.precision);
  const ang = r.angular;
  const area = mode === 'lsq' && ls ? ls.area : r.area;
  const angleCol = r.method !== 'directions';
  const sd = (v) => (v ? fx(v, cd) : 'held');
  el.innerHTML = `${travSheetHTML(raw, r, mode === 'lsq' ? ls : null)}
  <div class="panel stack" id="report">
    <div class="row between"><h3>Results</h3><span class="small muted">${{ lsq: 'Least squares adjustment', compass: 'Compass rule adjustment', none: 'Unadjusted' }[mode]}</span></div>
    <div class="metrics">
      <div class="metric hero">
        <div><div class="k">Precision</div><div class="v">${precisionText(r.precision)}</div></div>
        <span class="pill ${pc}">${pl}</span>
      </div>
      <div class="metric"><div class="k">Angular misclosure</div>
        <div class="v">${ang ? formatSeconds(ang.misclosure) : 'No check'}</div>
        <div class="s">${ang ? `${formatSeconds(ang.perAngle)} to each of ${ang.count} angles` : t.method === 'directions' ? 'Directions entered directly' : 'Add a closing angle to check'}</div></div>
      <div class="metric"><div class="k">Linear misclosure</div>
        <div class="v">${fx(r.linear, cd)} ${unit(j)}</div>
        <div class="s">N ${fxs(r.errN, cd)} · E ${fxs(r.errE, cd)}</div></div>
      <div class="metric"><div class="k">Total length</div><div class="v">${fx(r.perimeter, cd)} ${unit(j)}</div>
        <div class="s">${r.courses.length} courses</div></div>
      <div class="metric"><div class="k">${area != null ? 'Area' : 'Error direction'}</div>
        <div class="v" style="font-size:1rem">${area != null ? areaText(j, area) : (Number.isFinite(r.errorDir) ? fmtDir(j, r.errorDir) : '—')}</div></div>
    </div>
    ${r.warnings.map((w) => `<div class="notice">${esc(w)}</div>`).join('')}
    ${ang && ang.measuredSum != null ? `<p class="small muted" style="margin:0">Angle sum ${formatDMS(ang.measuredSum, 1)}, should be ${ang.expectedSum}°00'00" for ${ang.count} sides.</p>` : ''}
    <p class="hint" style="margin:0">Precision and misclosure are after the angles are balanced. Good is 1:10,000 or better and Fair is 1:5,000 or better. Check the standard your state or client requires.</p>

    <h3>Unadjusted</h3>
    <p class="hint" style="margin:0">As measured: no angle balancing and no adjustment.</p>
    <div class="scroll"><table>
      <thead><tr><th>From</th><th>To</th>${angleCol ? '<th>Angle</th>' : ''}<th>${dirLabel(j)}</th><th class="n">Distance</th><th class="n">Latitude</th><th class="n">Departure</th><th class="n">Northing</th><th class="n">Easting</th></tr></thead>
      <tbody>${raw.courses.map((c) => `<tr>
        <td class="t">${esc(c.from)}</td><td class="t">${esc(c.to)}</td>
        ${angleCol ? `<td>${c.angle != null ? formatDMS(c.angle, j.secDecimals) : ''}</td>` : ''}
        <td>${fmtDir(j, c.az)}</td><td class="n">${fx(c.dist, cd)}</td>
        <td class="n">${fx(c.lat, cd)}</td><td class="n">${fx(c.dep, cd)}</td>
        <td class="n">${fx(c.n, cd)}</td><td class="n">${fx(c.e, cd)}</td></tr>`).join('')}
        <tr><td class="t" colspan="${angleCol ? 4 : 3}"><b>Sum</b></td><td class="n">${fx(raw.perimeter, cd)}</td><td class="n">${fx(raw.sumLat, cd)}</td><td class="n">${fx(raw.sumDep, cd)}</td><td class="n" colspan="2">Misses by N ${fxs(raw.errN, cd)}, E ${fxs(raw.errE, cd)}</td></tr>
      </tbody></table></div>

    ${mode === 'compass' ? `
    <h3>Compass rule adjustment</h3>
    <div class="scroll"><table>
      <thead><tr><th>From</th><th>To</th>${angleCol ? '<th>Bal. angle</th>' : ''}<th>${dirLabel(j)}</th><th class="n">Corr. lat</th><th class="n">Corr. dep</th><th>Adj. ${dirLabel(j).toLowerCase()}</th><th class="n">Adj. dist</th></tr></thead>
      <tbody>${r.courses.map((c) => `<tr>
        <td class="t">${esc(c.from)}</td><td class="t">${esc(c.to)}</td>
        ${angleCol ? `<td>${formatDMS(c.angle, j.secDecimals)}</td>` : ''}
        <td>${fmtDir(j, c.az)}</td>
        <td class="n">${fxs(c.corrLat, cd)}</td><td class="n">${fxs(c.corrDep, cd)}</td>
        <td>${fmtDir(j, c.adjAz)}</td><td class="n">${fx(c.adjDist, cd)}</td></tr>`).join('')}
      </tbody></table></div>` : ''}

    ${mode === 'lsq' && lsErr ? `<div class="notice">${esc(lsErr)}</div>` : ''}
    ${mode === 'lsq' && ls ? `
    <h3>Least squares adjustment</h3>
    <div class="metrics">
      <div class="metric"><div class="k">Std. error of unit weight</div><div class="v">${fixed(ls.sigma0, 2)}</div>
        <div class="s">${ls.dof} degrees of freedom</div></div>
      <div class="metric"><div class="k">Chi-square test (95%)</div><div class="v">${ls.pass ? 'Passes' : 'Fails'}</div>
        <div class="s">${fixed(ls.vtpv, 2)} should be ${fixed(ls.chiLow, 2)} to ${fixed(ls.chiHigh, 2)}</div></div>
    </div>
    <p class="hint" style="margin:0">${ls.pass ? 'The residuals fit the standard errors you set.' : ls.vtpv > ls.chiHigh ? 'The residuals are bigger than the standard errors allow. Look for a blunder (a large v/σ below), or loosen the standard errors.' : 'The residuals are smaller than expected, so the standard errors are set too loose.'}${ls.heldBearing ? ' The first course bearing is held, since interior angles give no orientation of their own.' : ''}</p>
    <div class="scroll"><table>
      <thead><tr><th>From</th><th>To</th><th>Adj. ${dirLabel(j).toLowerCase()}</th><th class="n">Adj. dist</th></tr></thead>
      <tbody>${ls.courses.map((c) => `<tr><td class="t">${esc(c.from)}</td><td class="t">${esc(c.to)}</td><td>${fmtDir(j, c.az)}</td><td class="n">${fx(c.dist, cd)}</td></tr>`).join('')}</tbody>
    </table></div>
    <h3>Residuals</h3>
    <div class="scroll"><table>
      <thead><tr><th>Measurement</th><th class="n">Measured</th><th class="n">Adjusted</th><th class="n">Residual</th><th class="n">v/σ</th></tr></thead>
      <tbody>${ls.observations.map((o) => {
        const big = Math.abs(o.std) > 3;
        const val = (x) => (o.type === 'dist' ? fx(x, cd) : o.type === 'az' ? fmtDir(j, x) : formatDMS(x, j.secDecimals));
        return `<tr><td class="t">${{ dist: 'Distance', az: dirLabel(j), angle: 'Angle' }[o.type]} ${esc(o.label)}${o.note ? ` <span class="small muted">${esc(o.note)}</span>` : ''}</td>
          <td class="n">${val(o.measured)}</td><td class="n">${val(o.adjusted)}</td>
          <td class="n">${o.type === 'dist' ? fxs(o.residual, cd) : `${fxs(o.residual, 1)}″`}</td>
          <td class="n">${big ? `<b>${fxs(o.std, 2)}</b>` : fxs(o.std, 2)}</td></tr>`;
      }).join('')}</tbody>
    </table></div>
    <p class="hint" style="margin:0">Residual is adjusted minus measured. A v/σ over 3 points to a likely blunder.</p>` : ''}

    <h3>${mode === 'none' ? 'Unadjusted coordinates' : 'Adjusted coordinates'}</h3>
    <div class="scroll"><table>
      ${mode === 'lsq' && ls ? `<thead><tr><th>Point</th><th class="n">Northing</th><th class="n">Easting</th><th class="n">σN</th><th class="n">σE</th></tr></thead>
      <tbody>${ls.points.map((p) => `<tr><td class="t">${esc(p.name)}</td><td class="n">${fx(p.n, cd)}</td><td class="n">${fx(p.e, cd)}</td><td class="n">${sd(p.sN)}</td><td class="n">${sd(p.sE)}</td></tr>`).join('')}</tbody>`
      : `<thead><tr><th>Point</th><th class="n">Northing</th><th class="n">Easting</th></tr></thead>
      <tbody>${r.points.map((p) => `<tr><td class="t">${esc(p.name)}</td><td class="n">${fx(p.n, cd)}</td><td class="n">${fx(p.e, cd)}</td></tr>`).join('')}</tbody>`}
    </table></div>
    <div class="row no-print">
      <button class="primary" data-act="save-pts">Save points</button>
      <button data-act="pdf" data-kind="trav">Save PDF</button>
      <button data-act="csv">${inFrame ? 'Get' : 'Download'} CSV</button>
    </div>
    <details class="no-print"><summary class="small"><b>Notes and report</b></summary>
      <div class="row" style="margin-top:8px"><button data-act="copy-report">Copy report</button>${inFrame ? '' : '<button data-act="print">Print</button>'}</div>
    </details>
  </div>`;
  liveSheet.flashSheet(el, `trav:${ui.travId}`);
}

/**
 * The traverse as it would be booked in the field: what was turned and taped at
 * each station, filling in as it is typed. Directions and the closure fill in
 * once the traverse can be reduced (raw = unadjusted result, r = the adjusted one).
 */
function travSheetHTML(raw, r = null, ls = null) {
  const j = job(), t = trav(), cd = j.coordDecimals ?? 3, u = unit(j);
  const v = liveSheet.sheetVal;
  const isLoop = t.kind === 'loop';
  const angleCol = t.method !== 'directions';
  const names = [t.startName || '1', ...t.rows.map((x, i) => (isLoop && i === t.rows.length - 1 ? t.startName : x.to))];
  const typed = (x) => String(x ?? '').trim();
  const angText = (x) => { const a = parseAngle(x); return Number.isFinite(a) ? formatDMS(a, j.secDecimals) : typed(x); };
  const dirText = (x) => { const a = parseDirection(x); return Number.isFinite(a) ? fmtDir(j, a) : typed(x); };
  const distText = (x) => { const d = num(x); return d > 0 ? fx(d, cd) : typed(x); };
  // computeTraverse skips empty rows, so line its courses up with the rows that have something in them
  const filled = t.rows.map((x, i) => (typed(x.dist) || typed(x.angle) || typed(x.dir) ? i : -1)).filter((i) => i >= 0);
  const course = (i) => (raw ? raw.courses[filled.indexOf(i)] : null);
  const angleHead = t.method === 'interior' ? 'Int. angle' : 'Angle rt.';
  const setup = [];
  setup.push(['Start', `${typed(t.startName) || '—'}`, 'st']);
  setup.push(['N / E', [typed(t.startN), typed(t.startE)].some(Boolean) ? `${typed(t.startN) || '—'} / ${typed(t.startE) || '—'}` : '', 'sne']);
  if (t.method === 'interior') setup.push([`${dirLabel(j)} ${names[0]}–${names[1] || '2'}`, dirText(t.firstDir), 'fd']);
  if (t.method === 'anglesRight') setup.push([`Backsight ${dirLabel(j).toLowerCase()}`, dirText(t.bsDir), 'bs']);
  if (!isLoop) {
    setup.push(['Close on', typed(t.endName), 'en']);
    setup.push(['N / E', [typed(t.endN), typed(t.endE)].some(Boolean) ? `${typed(t.endN) || '—'} / ${typed(t.endE) || '—'}` : '', 'ene']);
  }
  if (t.method === 'anglesRight' && typed(t.closeAngle)) setup.push(['Closing angle', angText(t.closeAngle), 'ca']);
  const ang = r?.angular;
  const area = ls ? ls.area : r?.area;
  const cols = [27, 43, 30];
  // Long point names go one to a line, written smaller so they stay in their column
  const small = (n) => (n.length > 8 ? ` style="font-size:${Math.max(0.6, 7.6 / n.length).toFixed(2)}em${n.length < 16 ? ';white-space:nowrap' : ''}"` : '');
  const courseName = (i) => {
    const from = names[i] || '', to = names[i + 1] || '';
    return `${from}${to}`.length <= 8 ? v(`c${i}c`, `${from} – ${to}`)
      : `<span class="fs-under"${small(from)}>${v(`c${i}c`, from)}</span><span class="fs-under"${small(`– ${to}`)}>${v(`c${i}t`, `– ${to}`)}</span>`;
  };
  const line = (k, key, x, cls) => liveSheet.sheetLine(k, v(key, x), cls);
  const [grade, gradeText] = r ? precisionClass(r.precision) : ['', ''];
  return `<div class="stack fs-wrap">
    ${liveSheet.sheetTitle()}
    ${liveSheet.sheetBook(typed(t.name) || 'Traverse', liveSheet.sheetJobLine(j, [`${isLoop ? 'Closed loop' : 'Connecting'}, ${methodName(t.method).toLowerCase()}`, u]).replaceAll(' · ', ', '), `
      ${setup.map(([k, x, key]) => line(k, key, x)).join('')}
      <table>${liveSheet.sheetCols(cols)}<thead><tr><th><u>Course</u></th><th>${angleCol ? `<u>${angleHead}</u><span class="fs-under">${dirLabel(j)}</span>` : `<u>${dirLabel(j)}</u>`}</th><th><u>Dist., ${u}</u></th></tr></thead><tbody>
        ${t.rows.map((x, i) => {
          const c = course(i);
          return `<tr><td>${courseName(i)}</td>
            <td>${angleCol ? `${v(`c${i}a`, angText(x.angle))}<span class="fs-under">${v(`c${i}d`, c ? fmtDir(j, c.az) : '')}</span>` : v(`c${i}d`, dirText(x.dir))}</td>
            <td>${v(`c${i}l`, distText(x.dist))}</td></tr>`;
        }).join('')}
      </tbody></table>
      ${line('Total length', 'tl', r ? `${fx(r.perimeter, cd)} ${u}` : '', 'fs-gap')}
      ${angleCol ? line('Angular misclosure', 'am', ang ? formatSeconds(ang.misclosure) : r && !ang ? 'No check' : '') : ''}
      ${line('Linear misclosure', 'lm', r ? `${fx(r.linear, cd)} ${u}` : '')}
      ${isLoop ? line('Area', 'ar', area != null ? areaText(j, area) : '') : ''}
      ${line('Precision', 'pr', r ? precisionText(r.precision) : '', grade ? `fs-ringed ${grade}` : '')}
      ${r ? `<div class="fs-verdict ${grade}">${gradeText}${grade === 'good' ? ' ✓' : grade === 'bad' ? ' ✗' : ''}</div>
      ${sketch({ kind: r.kind, points: ls ? ls.points : r.points })}`
        : '<div class="fs-soft">Directions and the closure fill in when every course is complete.</div>'}`, cols)}
  </div>`;
}

function flagInvalid() {
  const t = trav();
  document.querySelectorAll('[data-row]').forEach((inp) => {
    const v = inp.value.trim();
    let bad = false;
    if (v) {
      const f = inp.dataset.f;
      if (f === 'angle') bad = !Number.isFinite(parseAngle(v));
      if (f === 'dir') bad = !Number.isFinite(parseDirection(v));
      if (f === 'dist') bad = !(num(v) > 0);
    }
    inp.setAttribute('aria-invalid', bad);
  });
  for (const k of ['firstDir', 'bsDir', 'closeDir']) {
    const inp = document.querySelector(`[data-t="${k}"]`);
    if (inp) inp.setAttribute('aria-invalid', !!inp.value.trim() && !Number.isFinite(parseDirection(inp.value)));
  }
  for (const k of ['startN', 'startE', 'endN', 'endE']) {
    const inp = document.querySelector(`[data-t="${k}"]`);
    if (inp) inp.setAttribute('aria-invalid', !!inp.value.trim() && !Number.isFinite(num(inp.value)));
  }
  const ca = document.querySelector('[data-t="closeAngle"]');
  if (ca) ca.setAttribute('aria-invalid', !!ca.value.trim() && !Number.isFinite(parseAngle(ca.value)));
  return t;
}

/** Plan sketch of the adjusted traverse, north up. */
function sketch(r) {
  const pts = [...r.points];
  if (r.kind === 'loop') pts.push(pts[0]);
  const ns = pts.map((p) => p.n), es = pts.map((p) => p.e);
  const minN = Math.min(...ns), maxN = Math.max(...ns), minE = Math.min(...es), maxE = Math.max(...es);
  const W = 400, H = 320, pad = 48;
  const s = Math.min((W - 2 * pad) / Math.max(maxE - minE, 1e-6), (H - 2 * pad) / Math.max(maxN - minN, 1e-6));
  const ox = (W - s * (maxE - minE)) / 2, oy = (H - s * (maxN - minN)) / 2;
  const X = (e) => ox + (e - minE) * s, Y = (n) => H - oy - (n - minN) * s;
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.e).toFixed(1)},${Y(p.n).toFixed(1)}`).join(' ');
  // Each name goes on the outside of the figure, clear of the lines
  const label = (p) => {
    const dx = X(p.e) - W / 2, dy = Y(p.n) - H / 2, len = Math.hypot(dx, dy) || 1;
    return `x="${(X(p.e) + 10 * dx / len).toFixed(1)}" y="${(Y(p.n) + 7 + 15 * dy / len).toFixed(1)}" text-anchor="${dx < -0.4 * len ? 'end' : dx > 0.4 * len ? 'start' : 'middle'}"`;
  };
  return `<svg class="sketch" viewBox="0 0 ${W} ${H}" role="img" aria-label="Sketch of the adjusted traverse">
    <defs>${liveSheet.PENCIL}</defs>
    <path d="${path}" fill="none" stroke="var(--ink)" stroke-width="2.2" stroke-linejoin="round" filter="url(#pencil)"/>
    ${r.points.map((p) => `<g><circle cx="${X(p.e).toFixed(1)}" cy="${Y(p.n).toFixed(1)}" r="5" fill="var(--surface)" stroke="var(--ink)" stroke-width="2"/><text ${label(p)}>${esc(p.name)}</text></g>`).join('')}
    ${sketchNorth(W)}
  </svg>`;
}
/** A north arrow drawn by hand in the top right corner of a sketch. */
const sketchNorth = (W) => `<g transform="translate(${W - 20},14)" fill="none" stroke="var(--ink)" stroke-width="2" stroke-linecap="round"><path d="M0,40 L0,0 M-6,10 L0,0 L6,10"/><text y="58" text-anchor="middle">N</text></g>`;

function reportText() {
  const j = job(), t = trav(), r = lastResult;
  if (!r) return '';
  const cd = j.coordDecimals ?? 3;
  const L = [];
  L.push(`TRAVERSE REPORT - ${t.name}`);
  L.push((j.quick ? 'Job: none' : `Job: ${j.name}${j.client ? ' (' + j.client + ')' : ''}`));
  L.push(`Date: ${new Date().toLocaleString()}`);
  L.push(`Type: ${t.kind === 'loop' ? 'Closed loop' : 'Connecting'}, ${methodName(t.method)}, ${{ lsq: 'least squares adjustment', none: 'unadjusted' }[t.adjust] || 'compass rule adjustment'}`);
  L.push(`Units: ${unit(j)}`);
  L.push('');
  if (r.angular) L.push(`Angular misclosure: ${formatSeconds(r.angular.misclosure)}  (${formatSeconds(r.angular.perAngle)} per angle, ${r.angular.count} angles)`);
  r.warnings.forEach((w) => L.push(`WARNING: ${w}`));
  L.push(`Linear misclosure: ${fx(r.linear, cd)} ${unit(j)}  (N ${fxs(r.errN, cd)}, E ${fxs(r.errE, cd)})`);
  L.push(`Total length: ${fx(r.perimeter, cd)} ${unit(j)}`);
  L.push(`Precision: ${precisionText(r.precision)}`);
  if (r.area != null) L.push(`Area: ${areaText(j, r.area)}`);
  L.push('');
  const raw = lastRaw, ls = t.adjust === 'lsq' ? lastLs : null;
  if (raw) {
    L.push('UNADJUSTED (as measured)');
    L.push(['From', 'To', dirLabel(j), 'Dist', 'Lat', 'Dep', 'North', 'East'].join('\t'));
    raw.courses.forEach((c) => L.push([c.from, c.to, fmtDir(j, c.az), fx(c.dist, cd), fx(c.lat, cd), fx(c.dep, cd), fx(c.n, cd), fx(c.e, cd)].join('\t')));
    L.push(`Misses by N ${fxs(raw.errN, cd)}, E ${fxs(raw.errE, cd)}`);
    L.push('');
  }
  if (ls) {
    L.push('LEAST SQUARES ADJUSTMENT');
    L.push(`Std. errors: angles ${ls.settings.sigmaAngle}", distances ${ls.settings.sigmaDist} ${unit(j)} + ${ls.settings.ppm} ppm`);
    L.push(`Std. error of unit weight ${fixed(ls.sigma0, 2)}, ${ls.dof} degrees of freedom, chi-square ${fixed(ls.vtpv, 2)} (${fixed(ls.chiLow, 2)} to ${fixed(ls.chiHigh, 2)}): ${ls.pass ? 'passes' : 'FAILS'}`);
    L.push(['From', 'To', 'Adj ' + dirLabel(j), 'Adj dist'].join('\t'));
    ls.courses.forEach((c) => L.push([c.from, c.to, fmtDir(j, c.az), fx(c.dist, cd)].join('\t')));
    L.push('');
    L.push('RESIDUALS (adjusted minus measured)');
    ls.observations.forEach((o) => L.push([`${{ dist: 'Distance', az: dirLabel(j), angle: 'Angle' }[o.type]} ${o.label}`, o.type === 'dist' ? fxs(o.residual, cd) : `${fxs(o.residual, 1)}"`, `v/s ${fxs(o.std, 2)}`].join('\t')));
    L.push('');
    L.push('ADJUSTED COORDINATES');
    L.push(['Point', 'Northing', 'Easting', 'sN', 'sE'].join('\t'));
    ls.points.forEach((p) => L.push([p.name, fx(p.n, cd), fx(p.e, cd), p.fixed ? 'held' : fx(p.sN, cd), p.fixed ? 'held' : fx(p.sE, cd)].join('\t')));
  } else {
    L.push(t.adjust === 'none' ? 'COURSES' : 'COMPASS RULE ADJUSTMENT');
    L.push(['From', 'To', dirLabel(j), 'Dist', 'Adj ' + dirLabel(j), 'Adj dist'].join('\t'));
    r.courses.forEach((c) => L.push([c.from, c.to, fmtDir(j, c.az), fx(c.dist, cd), fmtDir(j, c.adjAz), fx(c.adjDist, cd)].join('\t')));
    L.push('');
    L.push(t.adjust === 'none' ? 'COORDINATES' : 'ADJUSTED COORDINATES');
    L.push(['Point', 'Northing', 'Easting'].join('\t'));
    r.points.forEach((p) => L.push([p.name, fx(p.n, cd), fx(p.e, cd)].join('\t')));
  }
  return L.join('\n');
}


// ---------- stadia guidance (level runs and the COGO stadia tab) ----------
const stadiaTips = (open = false) => `<details class="tips"${open ? ' open' : ''}><summary class="small"><b>How to get good stadia readings</b></summary>
  <ol class="small" style="margin:8px 0 0;padding-left:1.2em;display:grid;gap:4px">${STADIA_TIPS.map((t) => `<li>${esc(t)}</li>`).join('')}</ol></details>`;

// ---------- level runs ----------
// The whole screen is one field book page: readings are typed on the page and
// the HI, elevations and closure fill in around them. A new line appears when the
// last point gets a backsight, so there is nothing to press while running levels.
const filled = (x) => String(x ?? '').trim() !== '';
const levRow = (sta, extra = {}) => ({ sta, bs: '', fs: '', is: '', desc: '', ...extra });
const levRead = (r) => filled(r.bs) || filled(r.fs) || filled(r.is);
const levSide = (r) => (!!r.side || filled(r.is)) && !filled(r.bs) && !filled(r.fs);
const nextTP = (l) => `TP${1 + Math.max(0, ...l.rows.map((r) => +(/^TP\s*(\d+)$/i.exec(String(r.sta).trim())?.[1] || 0)))}`;
/** Add the line for the next point once the last one has its backsight. Returns true if it added one. */
function growLevel(l) {
  if (l.rows.length && !filled(l.rows.at(-1).bs)) return false;
  l.rows.push(levRow(l.rows.length ? nextTP(l) : 'BM'));
  return true;
}

function viewLevel() {
  const j = job(), l = lev();
  const u = unit(j);
  // Runs started before the page grew by itself carry an unread closing line; the
  // Close button adds it back when it's wanted.
  const end = l.rows.at(-1);
  if (l.rows.length > 2 && !end.close && !levRead(end) && !filled(end.desc) && end.sta === l.rows[0].sta) l.rows.pop();
  growLevel(l);
  const open = document.getElementById('lv-set')?.open;
  const foot = (k, v, cls = '') => `<div class="lv-grid lv-f ${cls}"><span class="f-k">${k}</span><div class="f-v">${v}</div></div>`;
  $main.innerHTML = `
  <div class="stack lv">
    <div class="fb">
      <div class="fb-leaf fb-l" aria-hidden="true"></div><div class="fb-leaf fb-r" aria-hidden="true"></div>
      <div class="fb-cols lv-grid" aria-hidden="true">${'<i></i>'.repeat(6)}</div>
      <div class="lv-page">
        <div class="lv-head">
          <input id="l-name" class="lv-name" data-l="name" value="${esc(l.name)}" autocomplete="off" aria-label="Level run name">
          <div class="lv-sub">${esc(liveSheet.sheetJobLine(j, [l.kind === 'loop' ? 'Closed loop' : 'BM to BM', u]).replaceAll(' · ', ', '))}</div>
        </div>
        <div class="lv-grid lv-cols"><span class="c-sta">Sta.</span><span class="c-bs">BS +</span><span class="c-hi">HI</span><span class="c-fs">FS −</span><span class="c-el">Elev.</span><span class="c-adj">Adj.</span><span class="c-note">Description</span></div>
        <div id="lv-rows">${l.rows.map((r, i) => levelLine(l, r, i)).join('')}</div>
        <div class="lv-grid lv-sum"><span class="c-sta">Sum</span><span class="c-bs" id="lv-sbs"></span><span class="c-fs" id="lv-sfs"></span><span class="c-el" id="lv-sum"></span></div>
        ${foot('Closing elev.', '<span id="lv-ce"></span>')}
        ${foot('Known elev.', l.kind === 'connecting' ? `<input id="l-ee" inputmode="decimal" autocomplete="off" data-l="endElev" value="${esc(l.endElev)}" placeholder="Elev." aria-label="Known elevation of the closing benchmark (${u})">` : '<span id="lv-ke"></span>')}
        ${foot('Misclosure', '<span id="lv-mis"></span>', 'lv-mis')}
        ${foot(`Run length, ${u}`, `<input id="l-len" inputmode="decimal" autocomplete="off" data-l="length" value="${esc(l.length)}" aria-label="Run length (${u})">`)}
        ${foot('Allowable', '<span id="lv-al"></span>')}
        <div class="lv-verdict" id="lv-ok"></div>
      </div>
    </div>
    <div class="lv-bar no-print" id="lv-bar">
      <div id="lv-next" aria-live="polite"></div>
      <div class="row">
        <button data-act="lev-side">+ Side shot</button>
        <button data-act="lev-close" id="lv-close">${l.kind === 'loop' ? `Close on ${esc(l.rows[0].sta || 'BM')}` : 'Close on benchmark'}</button>
      </div>
    </div>
    <div id="results" class="stack"></div>
    <details class="panel no-print" id="lv-set"${open ? ' open' : ''}><summary><b>Run settings</b></summary>
      <div class="stack" style="margin-top:12px">
        <div class="row">${seg('kind', l.kind, [['loop', 'Closed loop'], ['connecting', 'Benchmark to benchmark']])}</div>
        <div class="grid2">
          <label>Standard<select id="l-order" data-l="order">${Object.entries(ORDERS).map(([k, o]) => `<option value="${k}" ${l.order === k ? 'selected' : ''}>${o.label}${o.mm ? ` (${o.mm} mm √km)` : ''}</option>`).join('')}</select></label>
          ${l.order === 'ft' ? `<label>Constant <span class="hint">${j.units === 'm' ? 'mm × √km' : 'ft × √miles, e.g. 0.05'}</span><input id="l-k" class="num" inputmode="decimal" data-l="customK" value="${esc(l.customK)}"></label>` : ''}
        </div>
        <div class="row between"><span><b>Adjust elevations</b></span>${seg('adjust', l.adjust, [['setups', 'By setups'], ['none', 'None']])}</div>
        <div class="row between"><span><b>Stadia hairs</b> <span class="hint">Sight lengths, balance and run length</span></span>${seg('stadia', l.stadia === 'on' ? 'on' : 'off', [['off', 'Off'], ['on', 'On']])}</div>
        ${l.stadia === 'on' ? `<div class="grid2">
          <label>Stadia factor K <span class="hint">Usually 100</span><input id="l-sk" class="num" inputmode="decimal" data-l="stadiaK" value="${esc(l.stadiaK ?? '')}" placeholder="${STADIA_DEFAULTS.K}"></label>
          <label>Stadia constant C (${u}) <span class="hint">0 for modern levels</span><input id="l-sc" class="num" inputmode="decimal" data-l="stadiaC" value="${esc(l.stadiaC ?? '')}" placeholder="${STADIA_DEFAULTS.C}"></label>
        </div>${stadiaTips()}` : ''}
        <div class="row"><button data-act="lev-report">Copy report</button>${inFrame ? '' : '<button data-act="print">Print</button>'}<span class="spacer"></span><button class="danger ghost" data-act="ask-del-lev">Delete level run</button></div>
      </div>
    </details>
  </div>`;
  renderLevelResults();
}

// Long names are written smaller so they still fit the station column (16px stops iOS zooming in).
const staSize = (name) => { const n = String(name ?? '').length; return n > 6 ? `font-size:max(16px,${(6.6 / n).toFixed(2)}em)` : ''; };

/** One point in the book. A side shot has no BS or HI, so its name runs across those columns. */
function levelLine(l, r, i) {
  const side = i > 0 && levSide(r);
  const name = esc(r.sta || `line ${i + 1}`);
  const read = (f, what, ph) => `<input id="lr${i}-${f}" class="c-${f === 'is' ? 'fs' : f}" inputmode="decimal" enterkeyhint="next" autocomplete="off" data-lrow="${i}" data-f="${f}" value="${esc(r[f])}" placeholder="${ph}" aria-label="${what}, ${name}">`;
  return `<div class="lv-item${side ? ' lv-side' : ''}"><div class="lv-grid">
    <input id="lr${i}-sta" class="c-sta" autocomplete="off" data-lrow="${i}" data-f="sta" value="${esc(r.sta)}" placeholder="${side ? 'Side shot name' : 'Point'}" aria-label="Point name, line ${i + 1}" style="${side ? '' : staSize(r.sta)}">
    ${side ? '' : `${read('bs', 'Backsight', 'BS')}<span class="c-hi" id="lv-h${i}"></span>`}
    ${i === 0 ? '' : side ? read('is', 'Side shot reading', 'FS') : read('fs', 'Foresight', 'FS')}
    ${i === 0 ? `<input id="l-se" class="c-el" inputmode="decimal" enterkeyhint="next" autocomplete="off" data-l="startElev" value="${esc(l.startElev)}" placeholder="Elev." aria-label="Starting benchmark elevation">` : `<span class="c-el" id="lv-e${i}"></span>`}
    <span class="c-adj" id="lv-a${i}"></span>
    <input id="lr${i}-d" class="c-note" autocomplete="off" data-lrow="${i}" data-f="desc" value="${esc(r.desc)}" placeholder="Description" aria-label="Description, ${name}">
    ${i === 0 ? '' : `<button class="lv-x no-print" data-act="del-lrow" data-i="${i}" aria-label="Remove ${name}">✕</button>`}
  </div>${!side && filled(r.is) ? `<label class="hair">Side shot reading ${read('is', 'Side shot reading', '')}</label>` : ''}${l.stadia === 'on' ? stadiaRow(r, i) : ''}</div>`;
}

// The stadia hairs for one point, on a line of their own under it.
// Back hairs go with the BS; fore hairs go with the FS or the side shot (IS).
function stadiaRow(r, i) {
  const hair = (f, label) => `<label class="hair">${label}<input id="lr${i}-${f}" inputmode="decimal" data-lrow="${i}" data-f="${f}" value="${esc(r[f] ?? '')}"></label>`;
  const side = i > 0 && levSide(r);
  return `<div class="hairs">
    ${side ? '' : `<span class="hair-group"><span class="small muted">BS hairs</span>${hair('bT', 'Top')}${hair('bB', 'Bottom')}</span>`}
    ${i === 0 ? '' : `<span class="hair-group"><span class="small muted">${side ? 'Side shot' : 'FS'} hairs</span>${hair('fT', 'Top')}${hair('fB', 'Bottom')}</span>`}
  </div>`;
}

/** What to read next in a run that is still going, and the box it goes in. */
function levelNext(l) {
  const first = l.rows[0], last = l.rows.at(-1), n = l.rows.length - 1;
  if (!filled(l.startElev)) return ['l-se', `Next: write in the elevation of ${first.sta || 'the benchmark'}`];
  if (!filled(first.bs)) return ['lr0-bs', `Next: backsight on ${first.sta || 'the benchmark'}`];
  // A side shot added above the next point is read before it
  const open = l.rows.findIndex((r, i) => i > 0 && levSide(r) && !levRead(r));
  if (open > 0) return [`lr${open}-is`, `Next: side shot on ${l.rows[open].sta || 'the point'}`];
  if (!levRead(last)) return [`lr${n}-fs`, `Next: foresight on ${last.sta || 'the next point'}`];
  return [`lr${n}-bs`, `Next: backsight on ${last.sta || 'this point'}, or close the run`];
}

let lastLevel = null;
/** Fill in the calculated values. The inputs stay put, so typing is never interrupted. */
function renderLevelResults() {
  const j = job(), l = lev(), u = unit(j), d = 3;
  const el = document.getElementById('results'), page = document.querySelector('.lv-page');
  if (!el || !page) return;
  page.querySelectorAll('input[inputmode="decimal"]').forEach((inp) => {
    const v = inp.value.trim();
    inp.setAttribute('aria-invalid', !!v && !Number.isFinite(num(v)));
  });
  let r = null, problem = '';
  try { r = computeLevel({ ...l, units: j.units }); }
  catch (e) { if (!e.pending && filled(l.startElev)) problem = e instanceof LevelError ? e.message : 'Something in the level book could not be read.'; }
  lastLevel = r;

  const book = levelBook(l);
  const put = (id, html) => { const n = document.getElementById(id); if (n) n.innerHTML = html; };
  const wr = (id, x, fmt = fx) => put(id, liveSheet.sheetVal(id, Number.isFinite(x) ? fmt(x, d) : ''));
  // computeLevel skips unread lines, so match its rows back to the page by the raw row
  const adj = new Map((r?.adjusted ? r.rows : []).map((x) => [x.src, x.adjElev]));
  l.rows.forEach((x, i) => {
    const b = book.rows[i];
    wr(`lv-h${i}`, filled(x.bs) ? b.hi : NaN);
    if (i > 0) wr(`lv-e${i}`, b.elev);
    wr(`lv-a${i}`, adj.get(x) ?? NaN);
  });
  const closed = r && !r.open;
  const hasMis = closed && Number.isFinite(r.misclosure), hasAl = hasMis && Number.isFinite(r.allowable);
  const any = book.sumBS || book.sumFS;
  wr('lv-sbs', any ? book.sumBS : NaN); wr('lv-sfs', any ? book.sumFS : NaN); wr('lv-sum', any ? book.sumBS - book.sumFS : NaN, fxs);
  wr('lv-ce', closed ? r.computedEnd : NaN);
  wr('lv-ke', num(l.startElev));
  wr('lv-mis', hasMis ? r.misclosure : NaN, fxs);
  wr('lv-al', hasAl ? r.allowable : NaN, (x) => `±${fx(x, d)}`);
  put('lv-ok', !hasMis || r.pass == null ? '' : r.pass ? '<span class="ok">Within allowable ✓</span>' : '<span class="over">Over allowable ✗</span>');
  // The closing sums are written in only once there is something to close
  page.classList.toggle('lv-started', l.rows.some((x, i) => i > 0 && filled(x.fs)));
  page.classList.toggle('lv-closed', !!closed);
  page.classList.toggle('lv-mised', !!hasMis);
  page.classList.toggle('lv-over', r?.pass === false);
  const len = document.getElementById('l-len');
  if (len) len.placeholder = r?.lengthSource === 'stadia' ? fx(r.length, 1) : '';
  const last = l.rows.at(-1), close = document.getElementById('lv-close');
  const closing = !levSide(last) && !filled(last.bs) && l.rows.length > 1 && !isTurningPoint(last.sta);
  if (close) close.style.display = closing ? 'none' : '';

  // The next box to fill is marked on the page, and named in the bar under it
  const [due, next] = !hasMis && closed ? ['l-ee', 'Next: write in the known elevation of the closing benchmark']
    : !hasMis ? levelNext(l) : !hasAl && !filled(l.length) ? ['l-len', 'Write in the run length to check it against the allowable'] : [];
  page.querySelectorAll('.lv-due').forEach((n) => n.classList.remove('lv-due'));
  if (due) document.getElementById(due)?.classList.add('lv-due');
  put('lv-next', problem ? `<div class="notice">${esc(problem)}</div>` : next ? `<p>${esc(next)}</p>` : '');
  document.getElementById('lv-bar').classList.toggle('stuck', !hasMis);
  el.innerHTML = `${r ? `<div class="row no-print">
      <button class="primary" data-act="pdf" data-kind="lev">Save PDF</button>
      <button data-act="lev-pts">Update point elevations</button>
      <button data-act="lev-csv">${inFrame ? 'Get' : 'Download'} CSV</button>
    </div>` : ''}
    ${r?.stadia ? `<div class="panel">${stadiaResults(r, u)}</div>` : ''}`;
  liveSheet.flashSheet(page, `lev:${ui.levId}`);
}

// Sight lengths from the stadia hairs: balance per setup, side shots and the middle hair check
function stadiaResults(r, u) {
  const s = r.stadia, lim = s.limits;
  const flag = (ok, txt) => ok === false ? ` <span class="pill bad">${txt}</span>` : '';
  const sides = r.rows.filter((x) => x.is != null && x.fsStadia && !x.fsStadia.error);
  const misreads = r.rows.flatMap((x) => [[x, x.bsStadia, 'BS'], [x, x.fsStadia, x.fs != null ? 'FS' : 'IS']])
    .filter(([, p]) => p && !p.error && p.midOk === false);
  return `<div class="stack" style="gap:8px">
    <h3 style="margin:0">Stadia sight lengths</h3>
    ${s.errors.length ? `<div class="notice">${s.errors.map(esc).join('<br>')}</div>` : ''}
    ${misreads.length ? `<div class="notice">Middle hair is more than ${fx(s.tolerance, 3)} ${u} from (top + bottom) ÷ 2 at ${misreads.map(([x, p, k]) => `${esc(x.sta)} ${k} (off ${fxs(p.midDiff, 3)})`).join(', ')}. Read all three hairs again.</div>` : ''}
    <div class="metrics">
      <div class="metric"><div class="k">ΣBS − ΣFS lengths</div><div class="v">${Number.isFinite(s.imbalance) ? `${fxs(s.imbalance, 1)} ${u}` : '—'}</div>
        <div class="s">${fx(s.sumBS, 1)} − ${fx(s.sumFS, 1)}</div></div>
      <div class="metric"><div class="k">Run length</div><div class="v">${Number.isFinite(s.length) ? `${fx(s.length, 1)} ${u}` : '—'}</div>
        <div class="s">${s.complete ? 'BS + FS sight lengths' : 'Enter hairs for every BS and FS'}</div></div>
      <div class="metric"><div class="k">Middle hair check</div><div class="v">${s.midChecked ? (s.midFails ? `${s.midFails} of ${s.midChecked} off` : 'Checks') : '—'}</div>
        <div class="s">Within ${fx(s.tolerance, 3)} ${u}</div></div>
    </div>
    ${s.setups.length ? `<div class="scroll"><table>
      <thead><tr><th>Setup</th><th class="n">BS length</th><th class="n">FS length</th><th class="n">Diff</th><th class="n">Running</th></tr></thead>
      <tbody>${s.setups.map((x) => `<tr><td class="t">${x.n}. ${esc(x.from)} → ${esc(x.to)}</td>
        <td class="n">${Number.isFinite(x.bs) ? fx(x.bs, 1) : '—'}</td><td class="n">${Number.isFinite(x.fs) ? fx(x.fs, 1) : '—'}${flag(x.sightOk, 'long')}</td>
        <td class="n">${Number.isFinite(x.diff) ? fxs(x.diff, 1) : '—'}${flag(x.setupOk, 'over')}</td><td class="n">${Number.isFinite(x.cum) ? fxs(x.cum, 1) : '—'}${flag(x.cumOk, 'over')}</td></tr>`).join('')}</tbody></table></div>` : ''}
    ${sides.length ? `<p class="small" style="margin:0">Side shot distances: ${sides.map((x) => `${esc(x.sta)} ${fx(x.fsStadia.dist, 1)} ${u}`).join(' · ')}</p>` : ''}
    <p class="hint" style="margin:0">Balance limits for ${esc((ORDERS[lim.order] || ORDERS.third).label.toLowerCase())} (FGCS 1984): ${fx(lim.setup, 1)} ${u} per setup, ${fx(lim.section, 1)} ${u} running, sights up to ${fx(lim.sight, 0)} ${u}.</p>
  </div>`;
}

function levelReportText() {
  const j = job(), l = lev(), r = lastLevel, u = unit(j);
  if (!r) return '';
  const L = [`LEVEL REPORT - ${l.name}`, (j.quick ? 'Job: none' : `Job: ${j.name}${j.client ? ' (' + j.client + ')' : ''}`), `Date: ${new Date().toLocaleString()}`,
    `Run: ${l.kind === 'loop' ? 'Closed loop' : 'Benchmark to benchmark'}, ${r.setups} setups, length ${Number.isFinite(r.length) ? r.length + ' ' + u : 'not given'}`, ''];
  L.push(`Sum BS ${fx(r.arithmetic.sumBS)}  Sum FS ${fx(r.arithmetic.sumFS)}  Difference ${fxs(r.arithmetic.diff)}  Arithmetic check: ${r.arithmetic.ok ? 'OK' : 'FAILED'}`);
  if (Number.isFinite(r.misclosure)) L.push(`Misclosure ${fxs(r.misclosure)} ${u}   Allowable ${Number.isFinite(r.allowable) ? '±' + fx(r.allowable) + ' ' + u + ' (' + (ORDERS[l.order] || ORDERS.third).label + ')' : 'not computed'}${r.pass == null ? '' : r.pass ? '   PASS' : '   FAIL'}`);
  L.push('');
  L.push(['Station', 'BS', 'HI', 'FS', 'IS', 'Elev', 'Corr', 'Adj elev', 'Note'].join('\t'));
  r.rows.forEach((x) => L.push([x.sta, x.bs != null ? fx(x.bs) : '', x.hi != null ? fx(x.hi) : '', x.fs != null ? fx(x.fs) : '', x.is != null ? fx(x.is) : '', fx(x.elev), fxs(x.corr), fx(x.adjElev), x.desc].join('\t')));
  if (r.stadia) {
    const s = r.stadia;
    L.push('', `STADIA SIGHT LENGTHS (K ${l.stadiaK || STADIA_DEFAULTS.K}, C ${l.stadiaC || STADIA_DEFAULTS.C})`);
    L.push(['Setup', 'BS length', 'FS length', 'Diff', 'Running'].join('\t'));
    s.setups.forEach((x) => L.push([`${x.n}. ${x.from} - ${x.to}`, fx(x.bs, 1), fx(x.fs, 1), fxs(x.diff, 1), fxs(x.cum, 1)].join('\t')));
    L.push(`Sum BS lengths ${fx(s.sumBS, 1)}  Sum FS lengths ${fx(s.sumFS, 1)}  Run length ${Number.isFinite(s.length) ? fx(s.length, 1) + ' ' + u : 'incomplete'}  Middle hair check: ${s.midFails ? s.midFails + ' of ' + s.midChecked + ' off' : 'OK'}`);
  }
  return L.join('\n');
}


// ---------- sewer measure downs ----------
const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const MATERIALS = ['PVC', 'RCP', 'VCP', 'DIP', 'CIP', 'HDPE', 'CMP', 'ACP', 'Brick', 'Other'];
// Structure type picker, grouped storm first. The sheet's system comes from these.
const typeOptions = (cur) => [...SYSTEMS, ['', 'Other']].map(([sys, label]) => {
  const opts = STRUCTURE_TYPES.filter((t) => t.system === sys).map((t) => `<option value="${t.code}" ${cur === t.code ? 'selected' : ''}>${esc(t.label)}</option>`).join('');
  return opts ? `<optgroup label="${label}">${opts}</optgroup>` : '';
}).join('');
const pointZ = (j, name) => { const p = findPoint(j, name); return p && p.z !== '' && p.z != null ? Number(p.z) : NaN; };
const pointDist = (j) => (a, b) => {
  const pa = findPoint(j, a);
  const pb = findPoint(j, b);
  return pa && pb ? inverse(pa, pb).dist : NaN;
};
function reduceSewer() {
  const j = job(), x = sew();
  const reduced = x.structures.map((st) => computeStructure(st, j.units, pointZ(j, st.name)));
  return { reduced, runs: pipeRuns(reduced, pointDist(j)) };
}
const mdText = (j, v) => (Number.isFinite(v) ? (j.units === 'ft' ? `${fixed(v, 2)} (${feetInches(v)})` : fixed(v, 3)) : '—');

function viewSewer() {
  const j = job(), x = sew(), u = unit(j);
  const names = x.structures.map((st) => st.name);
  $main.innerHTML = `
  <div class="split">
    <div class="stack">
      <div><div class="eyebrow">Sewer measure down</div>
        <input id="sw-name" data-sw="name" value="${esc(x.name)}" aria-label="Sheet name" style="font-family:var(--f-display);font-size:1.6rem;font-weight:700;background:transparent;border-color:transparent;padding-left:0">
      </div>
      <div class="row between"><span class="small muted" id="sw-system">${esc(sheetSystem(x)) || 'Pick a structure type'}</span>${liveSheet.sheetJumpButton()}</div>
      <p class="hint" style="margin:0">Measure downs are from rim to invert in ${u}${j.units === 'ft' ? `. Type decimals (6.42) or feet and inches (6'5", 6-5-1/2)` : ''}. Leave the rim blank to use the elevation of a saved point with the same name.</p>
      <datalist id="st-names">${names.map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist>
      ${x.structures.map((st, si) => {
        const pz = pointZ(j, st.name);
        return `<div class="panel stack" style="gap:10px">
        <div class="row" style="flex-wrap:nowrap">
          <input id="st${si}-name" data-st="${si}" data-f="name" value="${esc(st.name)}" aria-label="Structure name" style="font-family:var(--f-display);font-size:1.25rem;font-weight:700;max-width:160px">
          <select id="st${si}-type" data-st="${si}" data-f="type" aria-label="Structure type" style="max-width:170px">${typeOptions(st.type)}</select>
          <span class="spacer"></span>
          <button class="ghost icon-btn" data-act="del-st" data-i="${si}" aria-label="Remove ${esc(st.name)}">✕</button>
        </div>
        <label>Measure down to invert <span class="hint">required</span><input id="st${si}-sump" class="num" data-st="${si}" data-f="sump" value="${esc(st.sump)}"></label>
        <div class="scroll"><table class="entry">
          <thead><tr><th>Direction <span class="hint" style="text-transform:none;letter-spacing:0">optional</span></th><th>Measure down</th><th class="n">Invert</th><th>Size (in)</th><th>Material</th><th>To structure</th><th>Length</th><th></th></tr></thead>
          <tbody>${st.pipes.map((p, pi) => `<tr>
            <td><select id="p${si}-${pi}-dir" data-st="${si}" data-p="${pi}" data-f="dir" style="min-width:96px"><option value="">—</option>${DIRS.map((d) => `<option ${p.dir === d ? 'selected' : ''}>${d}</option>`).join('')}</select></td>
            <td><input id="p${si}-${pi}-md" class="w-dist" style="min-width:90px;width:90px" data-st="${si}" data-p="${pi}" data-f="md" value="${esc(p.md)}"></td>
            <td class="n" id="inv-${si}-${pi}">—</td>
            <td><input id="p${si}-${pi}-size" inputmode="decimal" data-st="${si}" data-p="${pi}" data-f="size" value="${esc(p.size)}" style="width:70px"></td>
            <td><select id="p${si}-${pi}-mat" data-st="${si}" data-p="${pi}" data-f="material" style="min-width:90px"><option value=""></option>${MATERIALS.map((m) => `<option ${p.material === m ? 'selected' : ''}>${m}</option>`).join('')}</select></td>
            <td><input id="p${si}-${pi}-to" list="st-names" data-st="${si}" data-p="${pi}" data-f="to" value="${esc(p.to)}" style="width:100px"></td>
            <td><input id="p${si}-${pi}-len" class="num" inputmode="decimal" data-st="${si}" data-p="${pi}" data-f="length" value="${esc(p.length)}" style="width:90px"></td>
            <td><button class="ghost icon-btn" data-act="del-pipe" data-i="${si}" data-p="${pi}" aria-label="Remove pipe">✕</button></td>
          </tr>`).join('')}</tbody>
        </table></div>
        <div class="row between"><button data-act="add-pipe" data-i="${si}">+ Pipe</button><span class="small muted" id="st-sum-${si}"></span></div>
        <div class="grid2">
          <label>Rim elevation <span class="hint">optional</span><input id="st${si}-rim" class="num" inputmode="decimal" data-st="${si}" data-f="rim" value="${esc(st.rim)}" placeholder="${Number.isFinite(pz) ? `${pz} (point)` : ''}"></label>
          <label>Notes<input id="st${si}-notes" data-st="${si}" data-f="notes" value="${esc(st.notes)}"></label>
        </div>
      </div>`;
      }).join('')}
      <div class="row"><button class="primary" data-act="add-st">+ Add structure</button></div>
      <div class="row no-print"><button class="danger ghost" data-act="ask-del-sew">Delete sheet</button></div>
    </div>
    <div class="sticky" id="results"></div>
  </div>`;
  renderSewerResults();
}

function renderSewerResults() {
  const j = job(), x = sew(), u = unit(j);
  const { reduced, runs } = reduceSewer();
  reduced.forEach((r, si) => {
    r.pipes.forEach((p, pi) => {
      const cell = document.getElementById(`inv-${si}-${pi}`);
      if (cell) cell.textContent = Number.isFinite(p.invert) ? fixed(p.invert, j.units === 'm' ? 3 : 2) : '—';
      const inp = document.getElementById(`p${si}-${pi}-md`);
      if (inp) inp.setAttribute('aria-invalid', p.mdBad);
    });
    const sum = document.getElementById(`st-sum-${si}`);
    if (sum) sum.textContent = r.hasRim ? `Depth ${mdText(j, r.depth)} · low invert ${fx(r.lowInvert, j.units === 'm' ? 3 : 2)}${r.rimSource === 'point' ? ' · rim from point' : ''}` : 'No rim elevation yet. The sheet leaves blanks for the office to fill in.';
  });
  const sysEl = document.getElementById('sw-system');
  if (sysEl) sysEl.textContent = sheetSystem(x) || 'Pick a structure type';
  const el = document.getElementById('results');
  if (!el) return;
  const d = j.units === 'm' ? 3 : 2;
  el.innerHTML = `
  <div class="stack fs-wrap">${liveSheet.sheetTitle()}${sewerSheetHTML(reduced, runs)}</div>
  <div class="panel stack">
    <h3>Pipe runs</h3>
    ${runs.length ? `<div class="scroll"><table>
      <thead><tr><th>Flow</th><th>Pipe</th><th class="n">Up inv</th><th class="n">Down inv</th><th class="n">Length</th><th class="n">Slope</th></tr></thead>
      <tbody>${runs.map((r) => `<tr>
        <td class="t">${Number.isFinite(r.fall) && !r.flat ? `<b>${esc(r.from)}</b> → ${esc(r.to)}` : `${esc(r.from)} – ${esc(r.to)}`}</td>
        <td class="t">${esc([r.size ? r.size + '"' : '', r.material].filter(Boolean).join(' '))}</td>
        <td class="n">${fx(r.upInv, d)}</td><td class="n">${fx(r.downInv, d)}</td>
        <td class="n">${Number.isFinite(r.length) ? fx(r.length, 1) : '—'}</td>
        <td class="n">${Number.isFinite(r.slope) ? `<b>${fixed(r.slope * 100, 2)}%</b>` : '—'}</td></tr>
        ${r.missing ? `<tr><td class="t small muted" colspan="6">${esc(r.missing)}</td></tr>` : !Number.isFinite(r.length) && Number.isFinite(r.fall) ? `<tr><td class="t small muted" colspan="6">Fall ${fx(r.fall, d)} ${u}. Enter a length, or save both structures as points, to get the slope.</td></tr>` : r.flat ? '<tr><td class="t small muted" colspan="6">Flat: both inverts are the same.</td></tr>' : ''}`).join('')}</tbody>
    </table></div>` : '<p class="muted" style="margin:0">Fill in "To structure" on a pipe to connect it to another structure. Slopes and flow direction show here.</p>'}
    <div class="row no-print">
      <button class="primary" data-act="pdf" data-kind="sew">Save PDF</button>
      <button data-act="sew-csv">${inFrame ? 'Get' : 'Download'} CSV</button>
    </div>
    <details class="no-print"><summary class="small"><b>Notes and report</b></summary>
      <div class="row" style="margin-top:8px"><button data-act="sew-report">Copy measure down sheet</button>${inFrame ? '' : '<button data-act="print">Print</button>'}</div>
    </details>
  </div>`;
  liveSheet.flashSheet(el, `sew:${ui.sewId}`);
}

function sewerSheetHTML(reduced, runs) {
  const j = job(), x = sew(), u = unit(j);
  const d = j.units === 'm' ? 3 : 2;
  const v = (k, val) => liveSheet.sheetVal(k, val);
  const cols = [15, 28, 27, 30];
  const line = (k, key, val, cls) => liveSheet.sheetLine(k, v(key, val), cls);
  const elev = (z) => (Number.isFinite(z) ? fx(z, d) : '');
  // Feet and inches go on the line under the decimal feet
  const inches = (md) => (j.units === 'ft' && Number.isFinite(md) ? `<span class="fs-under">${esc(feetInches(md))}</span>` : '');
  return liveSheet.sheetBook(x.name || 'Sewer measure down', liveSheet.sheetJobLine(j, [sheetSystem(x), 'Measure down', u]).replaceAll(' · ', ', '), `
    ${reduced.map((r, si) => {
      const st = x.structures[si];
      const pipes = r.pipes.filter((p) => has(p.md) || has(p.size) || has(p.material) || has(p.to) || has(p.dir));
      return `<div class="fs-name${si ? ' fs-gap' : ''}">${v(`s${si}n`, r.name || '')} <small>${esc(structureLabel(st.type))}</small></div>
        ${line('Rim elev.', `s${si}rim`, elev(r.rim) + (Number.isFinite(r.rim) && r.rimSource === 'point' ? ' (pt)' : ''))}
        ${line('MD to invert', `s${si}md`, Number.isFinite(r.sumpMd) ? mdText(j, r.sumpMd) : '')}
        ${line('Invert elev.', `s${si}ie`, elev(r.sumpElev))}
        ${pipes.length ? `<table>${liveSheet.sheetCols(cols)}<thead><tr><th><u>Dir.</u></th><th><u>Pipe</u></th><th><u>MD</u></th><th><u>Inv. elev.</u></th></tr></thead><tbody>
          ${pipes.map((p) => `<tr>
            <td>${v(`s${si}p${p.index}d`, p.dir || '')}</td>
            <td>${v(`s${si}p${p.index}s`, [p.size ? p.size + '"' : '', p.material].filter(Boolean).join(' '))}${p.to ? `<span class="fs-under">to ${v(`s${si}p${p.index}t`, p.to)}</span>` : ''}</td>
            <td>${v(`s${si}p${p.index}m`, Number.isFinite(p.mdValue) ? fixed(p.mdValue, d) : '')}${inches(p.mdValue)}</td>
            <td>${v(`s${si}p${p.index}i`, elev(p.invert))}</td></tr>`).join('')}
        </tbody></table>` : '<div class="fs-soft">No pipes entered yet</div>'}
        ${liveSheet.sheetLine('Notes', v(`s${si}no`, st.notes), 'fs-note')}`;
    }).join('')}
    ${runs.length ? `<div class="fs-name fs-gap">Pipe runs</div>
      ${runs.map((r, i) => `<div class="fs-run">${esc(r.from)} ${Number.isFinite(r.fall) && !r.flat ? '→' : '–'} ${esc(r.to)}</div>
        <div class="fs-run fs-in"><span>Up ${v(`r${i}u`, elev(r.upInv))}</span> <span>Down ${v(`r${i}d`, elev(r.downInv))}</span> <span>Slope ${v(`r${i}s`, Number.isFinite(r.slope) ? fixed(r.slope * 100, 2) + '%' : '')}</span></div>`).join('')}` : ''}`, cols);
}

function sewerReportText() {
  const j = job(), x = sew(), u = unit(j);
  const { reduced, runs } = reduceSewer();
  const d = j.units === 'm' ? 3 : 2;
  const L = [`SEWER MEASURE DOWN SHEET - ${x.name}${sheetSystem(x) ? ` (${sheetSystem(x)})` : ''}`, j.quick ? 'Job: none' : `Job: ${j.name}${j.client ? ' (' + j.client + ')' : ''}`, `Date: ${new Date().toLocaleString()}`, `Units: ${u}`, ''];
  const BLANK = '______________';
  const elev = (v) => (Number.isFinite(v) ? fx(v, d) : BLANK);
  const typeName = structureLabel;
  reduced.forEach((r, si) => {
    const st = x.structures[si];
    L.push(`${r.name} (${typeName(st.type)})`);
    L.push(`   Rim elevation: ${Number.isFinite(r.rim) ? fx(r.rim, d) + (r.rimSource === 'point' ? ' (from point)' : '') : BLANK}`);
    L.push(`   Measure down to invert: ${Number.isFinite(r.sumpMd) ? mdText(j, r.sumpMd) : BLANK}   Invert elevation: ${elev(r.sumpElev)}`);
    const pipes = r.pipes.filter((p) => has(p.md) || has(p.size) || has(p.material) || has(p.to));
    if (pipes.length) {
      L.push(`   Pipes:`);
      pipes.forEach((p) => L.push(`     ${(p.dir || '').padEnd(3)} ${(p.size ? p.size + '"' : '').padEnd(5)} ${(p.material || '').padEnd(6)} MD ${(Number.isFinite(p.mdValue) ? mdText(j, p.mdValue) : BLANK).padEnd(18)} Invert elevation ${elev(p.invert)}${p.to ? '  to ' + p.to : ''}${p.notes ? '  ' + p.notes : ''}`));
    }
    if (st.notes) L.push(`   Notes: ${st.notes}`);
    L.push('');
  });
  if (runs.length) {
    L.push('PIPE RUNS');
    runs.forEach((r) => L.push(`${r.from} ${Number.isFinite(r.fall) && !r.flat ? '->' : '-'} ${r.to}  ${r.size ? r.size + '" ' : ''}${r.material}  Up ${elev(r.upInv)}  Down ${elev(r.downInv)}  Length ${Number.isFinite(r.length) ? fx(r.length, 1) : BLANK}  Slope ${Number.isFinite(r.slope) ? fixed(r.slope * 100, 2) + '%' : BLANK}`));
  }
  return L.join('\n');
}
const has = (v) => v != null && String(v).trim() !== '';


// ---------- GPS tags ----------
const gpsPin = '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" class="pin"><path d="M7 13s4.5-4.6 4.5-7.6a4.5 4.5 0 0 0-9 0C2.5 8.4 7 13 7 13z" fill="currentColor"/><circle cx="7" cy="5.4" r="1.7" fill="var(--surface)"/></svg>';
const locating = new Set();
/** Location tagging is on unless the user turned it off (photos and notes need lat/long by default). */
const gpsOn = () => ui.gpsTag !== false;
function gpsToggle(label, extra = '') {
  return `<label class="gps-toggle"><input type="checkbox" id="gps-tag" ${gpsOn() ? 'checked' : ''}><span>${gpsPin} ${esc(label)}</span></label>
    ${gpsOn() ? `<p class="hint" style="margin:0">${esc(GPS_NOTE)}${extra ? ' ' + esc(extra) : ''}</p>` : ''}`;
}
function mapButtons(g) {
  return `<a class="btn" href="${esc(mapsUrl(g))}" target="_blank" rel="noopener">Open in Maps</a><a class="btn" href="${esc(directionsUrl(g))}" target="_blank" rel="noopener">Directions</a>`;
}
/** A small line under a note or photo: the lat/long, its accuracy and a map link. */
function geoLine(item) {
  if (locating.has(item.id)) return '<div class="geo-line small muted">Getting location…</div>';
  const g = item.geo;
  if (!g) return '';
  const u = unit(job());
  return `<div class="geo-line small">${gpsPin}<span class="mono">${esc(formatLatLon(g, 5))}</span> <span class="${isRough(g) ? 'warn' : 'muted'}">${esc(accuracyText(g, u))}${isRough(g) ? ' rough' : ''}</span> <span class="muted">${esc(sourceText(g))}</span> <a href="${esc(mapsUrl(g))}" target="_blank" rel="noopener">Map</a></div>`;
}
/** Wait for a fix and put it on each item (notes or photos). Shows progress while waiting. */
function attachFix(fixPromise, items, what) {
  items.forEach((it) => locating.add(it.id));
  const redraw = () => { if (ui.view === 'notes') viewNotes(); else if (ui.view === 'photos') viewPhotos(); else if (ui.view === 'monuments') viewMonuments(); };
  fixPromise.then((g) => {
    items.forEach((it) => { it.geo = g; });
    persist(true);
    if (isRough(g)) toast(`${what} location is rough (${accuracyText(g, unit(job()))})`);
  }).catch((e) => toast(`${what} saved without a location. ${e.message}`))
    .finally(() => { items.forEach((it) => locating.delete(it.id)); redraw(); });
}

// ---------- field notes ----------
function viewNotes() {
  const j = job();
  const sorted = [...j.notes].sort((a, b) => String(b.time).localeCompare(String(a.time)));
  let day = '';
  const items = sorted.map((n) => {
    const d = new Date(n.time);
    const head = d.toDateString() !== day ? (day = d.toDateString(), `<h3 style="margin-top:8px">${d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</h3>`) : '';
    return `${head}<div class="note" data-id="${esc(n.id)}">
      <span class="note-time">${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</span>
      <div class="note-body">${n.tag ? `<span class="tag">${esc(n.tag)}</span> ` : ''}<span class="note-text">${esc(n.text).replace(/\n/g, '<br>')}</span>${geoLine(n)}</div>
      <span class="row" style="gap:4px;flex-wrap:nowrap"><button class="ghost icon-btn" data-act="edit-note" data-id="${esc(n.id)}" aria-label="Edit note">✎</button><button class="ghost icon-btn" data-act="del-note" data-id="${esc(n.id)}" aria-label="Delete note">✕</button></span>
    </div>`;
  }).join('');
  $main.innerHTML = `
  <div class="stack" style="max-width:760px">
    <div><div class="eyebrow">Field notes</div><h1>Topographical daily field notes</h1></div>
    <div class="panel stack" style="gap:10px">
      <div class="row" style="gap:6px">${NOTE_CHIPS.map((c) => `<button type="button" class="chip" data-act="note-chip" data-tag="${c}" aria-pressed="${ui.noteTag === c}">${c}</button>`).join('')}</div>
      <textarea id="note-text" style="min-height:90px;font-family:var(--f-body);font-size:16px">${esc(ui.noteDraft || '')}</textarea>
      <div class="row between"><span class="small muted">${ui.noteTag ? `Tag: <b>${esc(ui.noteTag)}</b>` : 'Tap a button above to tag the note'}</span><button class="primary" data-act="add-note">Add note</button></div>
      ${gpsToggle('Tag new notes with my location')}
    </div>
    <div class="stack" style="gap:6px">${items || '<p class="muted">No notes yet. Your first one will show here with the time.</p>'}</div>
    ${j.notes.length ? `<details class="panel no-print"><summary class="small"><b>Notes and report</b></summary>
      <div class="row" style="margin-top:8px"><button data-act="copy-notes">Copy all notes</button><button data-act="notes-file">${inFrame ? 'Get' : 'Download'} as text</button><button data-act="pdf" data-kind="notes">Save PDF</button></div></details>` : ''}
  </div>`;
}

// ---------- control ties ----------
const MARKS = ['Mag nail', 'PK nail', 'Iron rod', 'Iron pipe', 'Rebar with cap', 'Chiseled X', 'Brass disk', 'Hub and tack', 'Spike', 'Other'];
function viewTies() {
  const j = job();
  if (!cpt2() && j.ties.length) ui.tieId = j.ties[0].id;
  const cp = cpt2();
  const list = `<div class="row" style="gap:6px">${j.ties.map((c) => `<button class="chip" data-act="open-tie" data-id="${esc(c.id)}" aria-pressed="${c.id === ui.tieId}">${esc(c.name || 'Unnamed')}</button>`).join('')}<button class="chip" data-act="new-tie">+ New point</button></div>`;
  if (!cp) {
    $main.innerHTML = `<div class="stack"><div><div class="eyebrow">Control ties</div><h1>Control ties</h1></div>${list}<p class="muted">Add a control point to record its mark, location and ties to nearby objects.</p></div>`;
    return;
  }
  $main.innerHTML = `
  <div class="split">
    <div class="stack">
      <div class="row between"><div><div class="eyebrow">Control ties</div><h1>Point ${esc(cp.name)}</h1></div>${liveSheet.sheetJumpButton()}</div>
      ${list}
      <div class="panel stack">
        <div class="grid3">
          <label>Point #<input id="cp-name" data-cp="name" list="pt-list" value="${esc(cp.name)}"></label>
          <label style="grid-column: span 2">Mark<select id="cp-mark" data-cp="mark">${MARKS.map((m) => `<option ${cp.mark === m ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
          <label>Northing<input id="cp-n" class="num" inputmode="decimal" data-cp="n" value="${esc(cp.n)}"></label>
          <label>Easting<input id="cp-e" class="num" inputmode="decimal" data-cp="e" value="${esc(cp.e)}"></label>
          <label>Elevation<input id="cp-z" class="num" inputmode="decimal" data-cp="z" value="${esc(cp.z)}"></label>
        </div>
        <label>Location<input id="cp-loc" data-cp="location" value="${esc(cp.location)}"></label>
        <datalist id="pt-list">${ptOptions(j)}</datalist>
        <p class="hint" style="margin:0">Type a saved point number to fill its coordinates.</p>
        <div class="stack" style="gap:6px">
          <label>Lat/long <span class="hint">Phone GPS, approximate</span><input id="cp-geo" value="${esc(cp.geo ? formatLatLon(cp.geo) : '')}" autocomplete="off"></label>
          <div class="row" style="gap:8px"><button data-act="cp-gps">${gpsPin}Use my location</button><span class="small muted" id="cp-geo-acc">${esc(cp.geo ? accuracyText(cp.geo, unit(j)) : '')}</span></div>
        </div>
      </div>
      <div class="panel stack">
        <div class="row between"><h3>Ties</h3><span class="small muted">Distances in ${unit(j)}</span></div>
        <div class="scroll"><table class="entry">
          <thead><tr><th>Object</th><th>Distance</th><th>Direction</th><th></th></tr></thead>
          <tbody>${cp.ties.map((t, i) => `<tr>
            <td><input id="tie${i}-obj" data-tie="${i}" data-f="object" value="${esc(t.object)}" style="min-width:120px"></td>
            <td><input id="tie${i}-d" class="num" style="width:78px" inputmode="decimal" data-tie="${i}" data-f="dist" value="${esc(t.dist)}"></td>
            <td><input id="tie${i}-dir" class="num" style="width:112px" data-tie="${i}" data-f="dir" value="${esc(t.dir)}" autocapitalize="characters"></td>
            <td><button class="ghost icon-btn" data-act="del-tie-row" data-i="${i}" aria-label="Remove tie">✕</button></td></tr>
            <tr class="tie-xy"><td colspan="4"><div class="row" style="gap:6px;flex-wrap:wrap;align-items:flex-end">
              <label class="tie-mini">Pt #<input id="tie${i}-pt" data-tie="${i}" data-f="pt" list="pt-list" value="${esc(t.pt || '')}" style="width:64px"></label>
              <label class="tie-mini">Northing<input id="tie${i}-n" class="num" inputmode="decimal" data-tie="${i}" data-f="n" value="${esc(t.n || '')}" style="width:104px"></label>
              <label class="tie-mini">Easting<input id="tie${i}-e" class="num" inputmode="decimal" data-tie="${i}" data-f="e" value="${esc(t.e || '')}" style="width:104px"></label>
              <span class="small" id="tie${i}-calc" aria-live="polite" style="flex-basis:100%;white-space:normal"></span></div></td></tr>`).join('')}</tbody>
        </table></div>
        <div class="row"><button data-act="add-tie-row">+ Tie</button></div>
        <p class="hint" style="margin:0">Direction is optional. Use a bearing or azimuth from the point, or a rough one like NE. The sketch draws ties to scale.</p>
        <p class="hint" style="margin:0">Give the point and a tie object coordinates (or a saved Pt #) and the distance and direction fill in by inverse. A taped distance you type is kept, and the difference from the inverse shows as a check.</p>
        <label>Notes<input id="cp-notes" data-cp="notes" value="${esc(cp.notes)}"></label>
      </div>
      <div class="row no-print"><button class="danger ghost" data-act="ask-del-tie">Delete point</button></div>
    </div>
    <div class="sticky" id="results"></div>
  </div>`;
  renderTieResults();
}

function renderTieResults() {
  const j = job(), cp = cpt2();
  const el = document.getElementById('results');
  if (!el || !cp) return;
  document.querySelectorAll('[data-tie]').forEach((inp) => {
    const v = inp.value.trim();
    if (inp.dataset.f === 'dist') inp.setAttribute('aria-invalid', !!v && !(Number(v) > 0));
    if (inp.dataset.f === 'dir') inp.setAttribute('aria-invalid', !!v && !Number.isFinite(parseTieDirection(v).az));
    if (inp.dataset.f === 'n' || inp.dataset.f === 'e') inp.setAttribute('aria-invalid', !!v && !Number.isFinite(Number(v)));
  });
  cp.ties.forEach((t, i) => {
    const r = resolveTie(cp, t);
    const d = document.getElementById(`tie${i}-d`), dir = document.getElementById(`tie${i}-dir`), out = document.getElementById(`tie${i}-calc`);
    if (d) { d.placeholder = r.calc ? fixed(r.calc.dist, 2) : ''; d.classList.toggle('calc', !!r.calc && r.distSrc === 'computed'); }
    if (dir) { dir.placeholder = r.calc ? fmtDir(j, r.calc.az) : ''; dir.classList.toggle('calc', r.dirSrc === 'computed'); }
    if (!out) return;
    if (!r.calc) { out.className = 'small muted'; out.textContent = ''; return; }
    const chk = tieCheckText(r);
    const big = Number.isFinite(r.check) && Math.abs(r.check) >= (unit(j) === 'm' ? 0.03 : 0.1);
    out.className = `small ${big ? 'warn-text' : 'calc-text'}`;
    out.textContent = chk ? `Taped ${fixed(r.dist, 2)} vs ${chk}` : `Computed: ${fixed(r.calc.dist, 2)} ${unit(j)}, ${fmtDir(j, r.calc.az)}`;
  });
  const g = tieGeometry(cp.ties, cp);
  const tagged = j.photos.filter((ph) => ph.tag && ph.tag.trim().toUpperCase() === String(cp.name).trim().toUpperCase());
  el.innerHTML = `
  <div class="stack fs-wrap">
    ${liveSheet.sheetTitle('Tie sheet')}
    ${tieSheetHTML(cp, g)}
    ${g.some((t) => t.guessed) ? '<p class="hint" style="margin:0">Dashed ties have no direction, so they are placed around the point.</p>' : ''}
  </div>
  <div class="panel stack">
    ${cp.geo ? `<div class="row no-print">${mapButtons(cp.geo)}</div>` : ''}
    ${tagged.length ? `<h3>Photos</h3><div class="thumbs">${tagged.map((ph) => `<button class="thumb" data-act="view-photo" data-id="${esc(ph.id)}"><img data-thumb="${esc(ph.id)}" alt="${esc(ph.caption || 'Photo')}"></button>`).join('')}</div>` : ''}
    <div class="row no-print">
      ${Number.isFinite(num(cp.n)) && Number.isFinite(num(cp.e)) ? '<button class="primary" data-act="tie-save-pt">Save as point</button>' : ''}
      <button data-act="nav" data-view="photos" data-tagto="${esc(cp.name)}">Add photo</button>
      <button data-act="pdf" data-kind="tie">Save PDF</button>
    </div>
    <details class="no-print"><summary class="small"><b>Notes and report</b></summary>
      <div class="row" style="margin-top:8px"><button data-act="copy-tie">Copy tie sheet</button>${inFrame ? '' : '<button data-act="print">Print</button>'}</div></details>
  </div>`;
  liveSheet.flashSheet(el, `tie:${ui.tieId}`);
  loadThumbs(el);
}

/** The control point's tie sheet as a field book page that fills in as you type. Same content as tieSheetText. */
function tieSheetHTML(cp, g) {
  const j = job(), u = unit(j);
  const v = liveSheet.sheetVal;
  const t = (x) => String(x ?? '').trim();
  const ties = cp.ties.map((x, i) => ({ x, i, r: resolveTie(cp, x) }));
  const anyCalc = ties.some(({ r }) => r.distSrc === 'computed' || tieCheckText(r));
  const cols = [43, 22, 35];
  const line = (k, key, x, cls) => liveSheet.sheetLine(k, v(key, t(x)), cls);
  return liveSheet.sheetBook(`Control point ${t(cp.name)}`, liveSheet.sheetJobLine(j, [u]).replaceAll(' · ', ', '), `
    ${line('Mark', 'mk', cp.mark)}
    ${line('Northing', 'n', cp.n)}
    ${line('Easting', 'e', cp.e)}
    ${line('Elevation', 'z', cp.z)}
    ${line('Location', 'loc', cp.location, 'fs-note')}
    ${line('Lat/long', 'geo', cp.geo ? formatLatLon(cp.geo) : '', 'fs-note')}
    <table>${liveSheet.sheetCols(cols)}<thead><tr><th><u>Tie to</u></th><th><u>Dist., ${u}</u></th><th><u>Direction</u></th></tr></thead><tbody>
      ${ties.map(({ x, i, r }) => {
        const tags = [r.distSrc === 'computed' ? 'calc' : '', tieCheckText(r), t(x.pt) ? `to pt ${t(x.pt)}` : ''].filter(Boolean);
        return `<tr><td>${i + 1}. ${v(`t${i}o`, t(x.object))}</td><td>${v(`t${i}d`, Number.isFinite(r.dist) ? fixed(r.dist, 2) : '')}</td><td>${v(`t${i}r`, tieDirText(x, r, j.dirMode))}</td></tr>
          ${tags.length ? `<tr><td colspan="3" class="fs-tags">${v(`t${i}x`, tags.join('; '))}</td></tr>` : ''}`;
      }).join('')}
    </tbody></table>
    ${anyCalc ? '<div class="fs-soft">calc = by inverse from coordinates; diff = measured minus calc</div>' : ''}
    ${line('Notes', 'no', cp.notes, 'fs-note')}
    ${tieSketch(cp, g)}`, cols);
}

/** A name split over two short lines for the sketch. */
function nameLines(name, max = 16) {
  if (name.length <= max) return [name];
  const at = name.lastIndexOf(' ', max), cut = at > 0 ? at : max;
  const rest = name.slice(cut).trim();
  return [name.slice(0, cut), rest.length > max ? `${rest.slice(0, max - 1)}…` : rest];
}

function tieSketch(cp, g) {
  const W = 400, H = 320;
  // Fit the point and its ties on the page, leaving room at the sides for the names
  const es = [0, ...g.map((t) => t.e)], ns = [0, ...g.map((t) => t.n)];
  const minE = Math.min(...es), maxE = Math.max(...es), minN = Math.min(...ns), maxN = Math.max(...ns);
  const sc = Math.min((W - 250) / Math.max(maxE - minE, 1e-6), (H - 100) / Math.max(maxN - minN, 1e-6));
  const X = (e) => W / 2 + (e - (minE + maxE) / 2) * sc, Y = (n) => H / 2 - (n - (minN + maxN) / 2) * sc;
  const c = { x: X(0), y: Y(0) };
  const lines = g.map((t) => {
    const x = X(t.e), y = Y(t.n), dx = x - c.x;
    const mx = (c.x + x) / 2, my = (c.y + y) / 2;
    // The name goes beside its object, or over or under it when the tie runs north or south
    const upright = Math.abs(dx) < 0.25 * Math.abs(y - c.y);
    const name = nameLines(t.object || 'Object');
    const anchor = upright ? 'middle' : dx < 0 ? 'end' : 'start';
    const tx = upright ? x : x + (dx < 0 ? -11 : 11);
    const ty = !upright ? y + 6 - 9 * (name.length - 1) : y < c.y ? y - 11 - 18 * (name.length - 1) : y + 22;
    return `<line x1="${c.x.toFixed(1)}" y1="${c.y.toFixed(1)}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="var(--ink)" stroke-width="2" ${t.guessed || t.approx ? 'stroke-dasharray="7 6"' : ''}/>
      <rect x="${(x - 5).toFixed(1)}" y="${(y - 5).toFixed(1)}" width="10" height="10" fill="var(--surface)" stroke="var(--ink)" stroke-width="2"/>
      ${name.map((s, i) => `<text x="${tx.toFixed(1)}" y="${(ty + 18 * i).toFixed(1)}" text-anchor="${anchor}">${esc(s)}</text>`).join('')}
      <text class="dim" x="${mx.toFixed(1)}" y="${(my + 6).toFixed(1)}" text-anchor="middle">${fixed(t.distValue, 2)}</text>`;
  }).join('');
  return `<svg class="sketch" viewBox="0 0 ${W} ${H}" role="img" aria-label="Sketch of ties from point ${esc(cp.name)}">
    <defs>${liveSheet.PENCIL}</defs>
    ${lines}
    <path d="M${c.x.toFixed(1)},${(c.y - 10).toFixed(1)} l9,16 h-18 Z" fill="var(--surface)" stroke="var(--ink)" stroke-width="2.2" stroke-linejoin="round"/><circle cx="${c.x}" cy="${c.y}" r="2" fill="var(--ink)"/>
    <text x="${c.x - 13}" y="${c.y + 8}" text-anchor="end">${esc(cp.name)}</text>
    ${sketchNorth(W)}
    ${g.length ? '' : `<text x="${c.x}" y="${H - 20}" text-anchor="middle" style="fill:var(--muted)">Add a tie with a distance to draw it</text>`}
  </svg>`;
}

// ---------- site photos ----------
const thumbUrls = new Map();
async function loadThumbs(root = document) {
  for (const img of root.querySelectorAll('img[data-thumb]')) {
    const id = img.dataset.thumb;
    if (!thumbUrls.has(id)) {
      try { const rec = await photos.getPhoto(id); if (rec?.thumb) thumbUrls.set(id, URL.createObjectURL(rec.thumb)); } catch {}
    }
    if (thumbUrls.has(id)) img.src = thumbUrls.get(id);
    else img.replaceWith(Object.assign(document.createElement('span'), { className: 'small muted', textContent: 'Not on this device' }));
  }
}
/** Point-number suggestions: the Points list and every imported file. */
const ptOptions = (j) => allPoints(j).map((p) => `<option value="${esc(p.name)}">${esc([p.desc, p.file].filter(Boolean).join(' · '))}</option>`).join('');

function tagNames(j) {
  const set = new Set();
  j.ties.forEach((c) => c.name && set.add(c.name));
  j.sewers.forEach((x) => x.structures.forEach((st) => st.name && set.add(st.name)));
  allPoints(j).forEach((p) => p.name && set.add(String(p.name)));
  return [...set];
}
function viewPhotos() {
  const j = job();
  const filter = ui.photoFilter || '';
  const shown = [...j.photos].reverse().filter((ph) => !filter || (ph.tag || '').toUpperCase() === filter.toUpperCase());
  const tags = [...new Set(j.photos.map((ph) => ph.tag).filter(Boolean))];
  const noLoc = j.photos.filter((ph) => !ph.geo && !locating.has(ph.id)).length;
  $main.innerHTML = `
  <div class="stack">
    <div><div class="eyebrow">Site photos</div><h1>Photos</h1></div>
    <div class="panel stack" style="gap:10px">
      <div class="grid2">
        <label>Tag new photos with <span class="hint">Point, structure or control point</span><input id="ph-tag" list="tag-list" value="${esc(ui.photoTag || '')}"></label>
        <label>Caption for new photos<input id="ph-cap" value="${esc(ui.photoCap || '')}"></label>
      </div>
      <datalist id="tag-list">${tagNames(j).map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist>
      <div class="row">
        <label class="btn primary" style="flex-direction:row;font-size:1rem;color:var(--accent-ink)">Take photo<input id="ph-camera" type="file" accept="image/*" capture="environment" hidden></label>
        <label class="btn" style="flex-direction:row;font-size:1rem;color:var(--ink)">Choose photos<input id="ph-pick" type="file" accept="image/*" multiple hidden></label>
        <span class="small muted" id="ph-status"></span>
      </div>
      ${gpsToggle('Tag photos I take with my location', 'Photos that already have a location saved in them (most camera photos) keep their own. A photo you choose that has none gets no location, since it may be from somewhere else; open it to add one.')}
      <p class="hint" style="margin:0">Photos are made smaller and kept on this phone so they open with no signal. Google Drive backup and backup files (on the Jobs screen) include them with your jobs.</p>
    </div>
    ${j.photos.length ? `<div class="row"><button data-act="ph-csv">${inFrame ? 'Get' : 'Download'} photo log (CSV)</button><button data-act="pdf" data-kind="photos">Photo log PDF</button>${noLoc ? `<span class="small warn-text">${noLoc} without a location</span>` : ''}</div>` : ''}
    ${tags.length ? `<div class="row" style="gap:6px"><button class="chip" data-act="ph-filter" data-tag="" aria-pressed="${!filter}">All</button>${tags.map((t) => `<button class="chip" data-act="ph-filter" data-tag="${esc(t)}" aria-pressed="${filter.toUpperCase() === t.toUpperCase()}">${esc(t)}</button>`).join('')}</div>` : ''}
    ${shown.length ? `<div class="gallery">${shown.map((ph) => `<button class="tile" data-act="view-photo" data-id="${esc(ph.id)}">
        <img data-thumb="${esc(ph.id)}" alt="${esc(ph.caption || 'Site photo')}">
        <span class="cap">${ph.geo ? `<span class="geo-pin" title="Has location">${gpsPin}</span>` : ''}${ph.tag ? `<b>${esc(ph.tag)}</b> ` : ''}${esc(ph.caption || '')}<br><span class="muted">${new Date(ph.time).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>${ph.geo ? `<br><span class="mono small ll">${esc(formatLatLon(ph.geo, 5))}</span>` : locating.has(ph.id) ? '<br><span class="small muted">Getting location…</span>' : '<br><span class="small warn-text">No location</span>'}</span>
      </button>`).join('')}</div>` : '<p class="muted">No photos yet. Take one or choose some from your phone.</p>'}
  </div>`;
  loadThumbs($main);
}

/** Photos taken this recently (by the time saved in them) were just taken here, so the phone's location fits them. */
const JUST_TAKEN_MS = 10 * 60 * 1000;

async function addPhotos(files, fromCamera = false) {
  const r = await savePhotoFiles(files, { fromCamera, tag: (ui.photoTag || '').trim(), caption: (ui.photoCap || '').trim(), status: document.getElementById('ph-status') });
  viewPhotos();
  const missing = r.added.length - r.fromPhoto - r.needFix;
  if (r.added.length) toast(`${r.added.length} photo${r.added.length === 1 ? '' : 's'} saved${missing ? `. ${missing} had no location in ${missing === 1 ? 'it' : 'them'}: open ${missing === 1 ? 'it' : 'each'} to add one` : ''}`);
}

/**
 * Save picked or camera photos to the job's Site photos: read their GPS from the
 * file, shrink them, and ask the phone for a fix for ones just taken with none.
 * Returns { added (photo records), fromPhoto, needFix }. Boundary notes uses it too.
 */
async function savePhotoFiles(files, { fromCamera = false, tag = '', caption = '', status = null } = {}) {
  const j = job();
  // Ask for a fix while the photo is being shrunk, so the wait overlaps. Only
  // used for photos with no GPS of their own that were taken just now.
  let fix = null;
  const phoneFix = () => { if (!fix) { fix = getFix(); fix.catch(() => {}); } return fix; };
  if (fromCamera && gpsOn()) phoneFix();
  const added = [], needFix = [];
  let fromPhoto = 0;
  for (const f of files) {
    try {
      if (status) status.textContent = `Saving ${added.length + 1} of ${files.length}…`;
      // Read the EXIF before shrinking: the canvas copy loses it.
      const exif = await readExifFile(f);
      const { blob, thumb, w, h } = await photos.shrink(f);
      const id = store.uid();
      await photos.putPhoto(id, { blob, thumb });
      const time = (exif.taken || new Date(f.lastModified || Date.now())).toISOString();
      const rec = { id, time, tag, caption, w, h, name: f.name };
      if (exif.gps) { rec.geo = cleanFix(exif.gps, { src: 'exif', time }); fromPhoto++; }
      else if (gpsOn() && (fromCamera || (exif.taken && Math.abs(Date.now() - exif.taken.getTime()) < JUST_TAKEN_MS))) needFix.push(rec);
      j.photos.push(rec); added.push(rec);
    } catch (e) { toast(e.message || 'A photo could not be saved'); }
  }
  persist(true);
  if (needFix.length) attachFix(phoneFix(), needFix, 'Photo');
  return { added, fromPhoto, needFix: needFix.length };
}

/** The JPEG with its lat/long written back in, so the location travels with the file. */
async function photoWithGps(ph, blob) {
  if (!ph.geo) return blob;
  try { return new Blob([writeJpegGps(new Uint8Array(await blob.arrayBuffer()), ph.geo)], { type: 'image/jpeg' }); } catch { return blob; }
}

async function showPhoto(id) {
  const j = job(), ph = j.photos.find((x) => x.id === id);
  if (!ph) return;
  let url = '';
  try { const rec = await photos.getPhoto(id); if (rec?.blob) url = URL.createObjectURL(rec.blob); } catch {}
  const wrap = document.createElement('div');
  wrap.className = 'viewer';
  wrap.innerHTML = `<div class="panel stack" style="width:min(900px,100%);max-height:94vh;overflow:auto">
    <div class="row between"><h3>${esc(ph.tag || 'Photo')}</h3><button class="ghost icon-btn" data-x aria-label="Close">✕</button></div>
    ${url ? `<img src="${url}" alt="${esc(ph.caption || 'Site photo')}" style="width:100%;border-radius:8px">` : '<p class="muted">This photo is not stored on this device.</p>'}
    <div class="grid2">
      <label>Tag<input id="pv-tag" list="tag-list2" value="${esc(ph.tag || '')}"></label>
      <label>Caption<input id="pv-cap" value="${esc(ph.caption || '')}"></label>
    </div>
    <datalist id="tag-list2">${tagNames(j).map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist>
    <p class="small muted" style="margin:0">${new Date(ph.time).toLocaleString()} · ${ph.w}×${ph.h}</p>
    <div class="stack" style="gap:6px">
      <span class="eyebrow">Location</span>
      ${ph.geo ? `${geoLine(ph)}<div class="row">${mapButtons(ph.geo)}</div>` : '<p class="small warn-text" style="margin:0">No location saved with this photo.</p>'}
      <div class="row" style="gap:8px;align-items:flex-end">
        <label style="flex:1 1 220px">Lat/long <span class="hint">Decimal or DMS</span><input id="pv-geo" value="${esc(ph.geo ? formatLatLon(ph.geo) : '')}" autocomplete="off"></label>
        <button data-here>${gpsPin}Use my location</button>
        ${ph.geo ? '<button class="ghost" data-nogeo>Remove</button>' : ''}
      </div>
    </div>
    <div class="row"><button class="primary" data-save>Save changes</button>${url && !inFrame ? '<button data-dl>Save to device</button>' : ''}<span class="spacer"></span><button class="danger" data-del>Delete photo</button></div>
  </div>`;
  document.body.appendChild(wrap);
  const close = () => { dismissLayer(wrap); if (url) URL.revokeObjectURL(url); };
  wrap.addEventListener('click', async (e) => {
    if (e.target === wrap || e.target.closest('[data-x]')) close();
    if (e.target.closest('[data-save]')) {
      ph.tag = wrap.querySelector('#pv-tag').value.trim(); ph.caption = wrap.querySelector('#pv-cap').value.trim();
      const typed = wrap.querySelector('#pv-geo').value.trim();
      if (!typed) delete ph.geo;
      else if (!(ph.geo && formatLatLon(ph.geo) === typed)) {
        const p = parseLatLon(typed);
        if (!p) { toast('That lat/long could not be read. Try 40.7128, -74.0060'); wrap.querySelector('#pv-geo').focus(); return; }
        if (!(ph.geo && formatLatLon(ph.geo) === formatLatLon(p))) ph.geo = cleanFix(p, { src: 'typed' });
      }
      persist(true); close(); render(); toast('Saved');
    }
    if (e.target.closest('[data-nogeo]')) { delete ph.geo; persist(true); close(); render(); toast('Location removed'); return; }
    if (e.target.closest('[data-here]')) {
      const b = e.target.closest('[data-here]');
      b.disabled = true; b.lastChild.textContent = 'Getting location…';
      getFix().then((g) => {
        ph.geo = g; persist(true); close(); render(); showPhoto(id);
        toast(isRough(g) ? `Location saved, but it is rough (${accuracyText(g, unit(j))})` : 'Location saved');
      }).catch((err) => { toast(err.message); b.disabled = false; b.lastChild.textContent = 'Use my location'; });
      return;
    }
    if (e.target.closest('[data-dl]')) {
      // Write the lat/long into the file so it shows in Google Photos, Windows, Maps and CAD.
      let href = url, tmp = '';
      try { const rec = await photos.getPhoto(id); if (rec?.blob && ph.geo) href = tmp = URL.createObjectURL(await photoWithGps(ph, rec.blob)); } catch {}
      if (tmp) setTimeout(() => URL.revokeObjectURL(tmp), 4000);
      const a = Object.assign(document.createElement('a'), { href, download: `${(ph.tag || 'photo').replace(/[^\w-]+/g, '_')}_${ph.time.slice(0, 10)}.jpg` });
      document.body.appendChild(a); a.click(); a.remove();
    }
    if (e.target.closest('[data-del]')) {
      const b = e.target.closest('[data-del]');
      if (b.dataset.sure) {
        j.photos = j.photos.filter((x) => x.id !== id);
        photos.deletePhoto(id).catch(() => {});
        thumbUrls.delete(id);
        persist(true); close(); render(); toast('Photo deleted');
      } else { b.dataset.sure = '1'; b.textContent = 'Tap again to delete'; }
    }
  });
}

// ---------- COGO ----------
function pointFields(id, label) {
  const j = job(), c = ui.cogo || {};
  return `<div class="stack" style="gap:6px">
    <span class="eyebrow">${label}</span>
    <div class="grid3">
      <label>Point #<input id="${id}-p" data-c="${id}P" list="pt-list" value="${esc(c[id + 'P'] || '')}"></label>
      <label>Northing<input id="${id}-n" class="num" inputmode="decimal" data-c="${id}N" value="${esc(c[id + 'N'] || '')}"></label>
      <label>Easting<input id="${id}-e" class="num" inputmode="decimal" data-c="${id}E" value="${esc(c[id + 'E'] || '')}"></label>
    </div></div>`;
}

function viewCogo() {
  const j = job();
  ui.cogo = ui.cogo || {};
  const tab = ui.cogoTab || 'inverse';
  const c = ui.cogo;
  const f = (key, label, ph = '', mode = 'decimal') => `<label>${label}<input id="c-${key}" class="num" ${mode === 'text' ? 'autocapitalize="characters"' : `inputmode="${mode}"`} data-c="${key}" value="${esc(c[key] || '')}"${ph ? ` placeholder="${ph}"` : ''}></label>`;
  let body = '';
  if (tab === 'inverse') body = pointFields('a', 'From point') + pointFields('b', 'To point');
  if (tab === 'forward') body = pointFields('a', 'From point') + `<div class="grid2">${f('dir', dirLabel(j), '', 'text')}${f('dist', `Distance (${unit(j)})`)}</div><label>New point # <span class="hint">To save the result</span><input id="c-newP" data-c="newP" value="${esc(c.newP || '')}"></label>`;
  if (tab === 'intersect') {
    const kind = c.ix || 'dd';
    body = `<div class="row">${seg('ix', kind, [['dd', `${dirLabel(j)} – ${dirLabel(j)}`], ['rr', 'Distance – Distance'], ['dr', `${dirLabel(j)} – Distance`]])}</div>`
      + pointFields('a', 'Point A') + `<div class="grid2">${kind === 'rr' ? f('r1', `Distance from A (${unit(j)})`) : f('d1', `${dirLabel(j)} from A`, '', 'text')}</div>`
      + pointFields('b', 'Point B') + `<div class="grid2">${kind === 'dd' ? f('d2', `${dirLabel(j)} from B`, '', 'text') : f('r2', `Distance from B (${unit(j)})`)}</div>`
      + `<label>New point # <span class="hint">To save the result</span><input id="c-newP" data-c="newP" value="${esc(c.newP || '')}"></label>`;
  }
  if (tab === 'convert') {
    const cv = c.cv || 'brg';
    body = `<div class="row">${seg('cv', cv, [['brg', 'Bearing ↔ Azimuth'], ['ang', 'Angle formats']])}</div>`
      + (cv === 'brg'
        ? `${f('brg', 'Bearing or azimuth', '', 'text')}
          <p class="hint" style="margin:0">Type a bearing (starts with N or S) to get the azimuth, or an azimuth (0 to 360) to get the bearing. Angles go in like the rest of the app: 45.3015, 45 30 15 or 45°30'15". Due directions work too: N, E, S, W or DUE EAST.</p>`
        : f('ang', 'Angle or direction', '', 'text'));
  }
  if (tab === 'stadia') {
    const ak = c.sak || 'level';
    body = `<div class="grid3">${f('sT', `Top hair (${unit(j)})`)}${f('sM', 'Middle hair')}${f('sB', `Bottom hair (${unit(j)})`)}</div>
      <div class="row">${seg('sak', ak, [['level', 'Level sight'], ['vertical', 'Vertical angle'], ['zenith', 'Zenith angle']])}</div>
      ${ak === 'level' ? '' : `<div class="grid2">${f('sA', ak === 'zenith' ? 'Zenith angle' : 'Vertical angle (+ up, − down)', '', 'text')}</div>`}
      <div class="grid2">${f('sK', 'Stadia factor K', String(STADIA_DEFAULTS.K))}${f('sC', `Stadia constant C (${unit(j)})`, String(STADIA_DEFAULTS.C))}</div>
      <details${c.sZ || c.sHI ? ' open' : ''}><summary class="small"><b>Elevation of the rod point</b> <span class="hint">optional</span></summary>
        <div class="grid2" style="margin-top:8px">${f('sZ', `Instrument station elevation (${unit(j)})`)}${f('sHI', `Instrument height (${unit(j)})`, 'height of the instrument above the station')}</div></details>
      ${stadiaTips(!c.sT && !c.sB)}`;
  }

  $main.innerHTML = `
  <div class="split">
    <div class="stack">
      <div><div class="eyebrow">COGO</div><h1>Calculators</h1></div>
      <div class="tabs" role="tablist">${[['inverse', 'Inverse'], ['forward', 'Point by direction'], ['intersect', 'Intersection'], ['convert', 'Angle converter'], ['stadia', 'Stadia distance']].map(([k, l]) =>
        `<button role="tab" aria-selected="${tab === k}" data-act="cogo-tab" data-tab="${k}">${l}</button>`).join('')}</div>
      <div class="panel stack">${body}</div>
      <datalist id="pt-list">${ptOptions(j)}</datalist>
      <p class="hint" style="margin:0">Type a saved point number to fill its coordinates. Points come from the Points list and your imported files in File Explorer.</p>
    </div>
    <div class="sticky" id="results"></div>
  </div>`;
  renderCogo();
}

function cpt(id) {
  const c = ui.cogo;
  return { n: num(c[id + 'N']), e: num(c[id + 'E']) };
}
const okPt = (p) => Number.isFinite(p.n) && Number.isFinite(p.e);

function renderCogo() {
  const j = job(), c = ui.cogo, tab = ui.cogoTab || 'inverse', cd = j.coordDecimals ?? 3;
  const el = document.getElementById('results');
  if (!el) return;
  const wrap = (inner) => `<div class="panel stack"><h3>Result</h3>${inner}</div>`;
  const need = (msg) => wrap(`<p class="muted" style="margin:0">${msg}</p>`);
  const ptRow = (p, label, i) => `<div class="metric"><div class="k">${esc(label)}</div><div class="v">N ${fx(p.n, cd)}<br>E ${fx(p.e, cd)}</div>
     <div class="row" style="margin-top:6px"><button data-act="cogo-save" data-n="${p.n}" data-e="${p.e}" data-i="${i}">Save as point ${esc(c.newP || '')}</button></div></div>`;
  const a = cpt('a'), b = cpt('b');

  if (tab === 'inverse') {
    if (!okPt(a) || !okPt(b)) { el.innerHTML = need('Enter both points.'); return; }
    const r = inverse(a, b);
    el.innerHTML = wrap(`<div class="metrics">
      <div class="metric hero"><div><div class="k">${dirLabel(j)}</div><div class="v">${fmtDir(j, r.az)}</div></div></div>
      <div class="metric"><div class="k">Distance</div><div class="v">${fx(r.dist, cd)} ${unit(j)}</div></div>
      <div class="metric"><div class="k">Reverse</div><div class="v" style="font-size:1rem">${fmtDir(j, norm360(r.az + 180))}</div></div>
      <div class="metric"><div class="k">ΔN</div><div class="v">${fxs(r.dN, cd)}</div></div>
      <div class="metric"><div class="k">ΔE</div><div class="v">${fxs(r.dE, cd)}</div></div>
      <div class="metric"><div class="k">Azimuth</div><div class="v" style="font-size:1rem">${formatDirection(r.az, 'azimuth', j.secDecimals)}</div></div>
      <div class="metric"><div class="k">Bearing</div><div class="v" style="font-size:1rem">${formatBearing(r.az, j.secDecimals)}</div></div>
    </div>`);
  }
  if (tab === 'forward') {
    const az = parseDirection(c.dir), d = num(c.dist);
    if (!okPt(a) || !Number.isFinite(az) || !Number.isFinite(d)) { el.innerHTML = need(`Enter the from point, a ${dirLabel(j).toLowerCase()}, and a distance.`); return; }
    el.innerHTML = wrap(`<div class="metrics">${ptRow(forward(a, az, d), 'New point', 0)}</div>`);
  }
  if (tab === 'intersect') {
    const kind = c.ix || 'dd';
    let sols = [];
    if (!okPt(a) || !okPt(b)) { el.innerHTML = need('Enter both points.'); return; }
    if (kind === 'dd') {
      const d1 = parseDirection(c.d1), d2 = parseDirection(c.d2);
      if (!Number.isFinite(d1) || !Number.isFinite(d2)) { el.innerHTML = need('Enter a direction from each point.'); return; }
      const p = intersectDirDir(a, d1, b, d2);
      if (!p) { el.innerHTML = need('Those lines are parallel and never meet.'); return; }
      sols = [{ ...p, label: 'Intersection' }];
    } else if (kind === 'rr') {
      const r1 = num(c.r1), r2 = num(c.r2);
      if (!(r1 > 0) || !(r2 > 0)) { el.innerHTML = need('Enter a distance from each point.'); return; }
      sols = intersectDistDist(a, r1, b, r2).map((p) => ({ ...p, label: p.side === 'on line' ? 'Single solution' : `${p.side === 'right' ? 'Right' : 'Left'} of A → B` }));
      if (!sols.length) { el.innerHTML = need('No solution. The distances are too short to reach or one circle sits inside the other.'); return; }
    } else {
      const d1 = parseDirection(c.d1), r2 = num(c.r2);
      if (!Number.isFinite(d1) || !(r2 > 0)) { el.innerHTML = need('Enter a direction from A and a distance from B.'); return; }
      sols = intersectDirDist(a, d1, b, r2).map((p, i, arr) => ({ ...p, label: arr.length === 1 ? 'Single solution' : (p.along < 0 ? 'Behind A' : i === 0 ? 'Nearer to A' : 'Farther from A') }));
      if (!sols.length) { el.innerHTML = need('No solution. The line misses that circle.'); return; }
    }
    el.innerHTML = wrap(`<div class="metrics">${sols.map((p, i) => ptRow(p, p.label, i)).join('')}</div>`);
  }
  if (tab === 'stadia') {
    if (!String(c.sT || '').trim() || !String(c.sB || '').trim()) { el.innerHTML = need('Enter the top and bottom hair readings.'); return; }
    const ak = c.sak || 'level';
    const angle = ak === 'level' ? undefined : parseAngle(c.sA);
    if (ak !== 'level' && !Number.isFinite(angle)) { el.innerHTML = need(`Enter the ${ak} angle, such as ${ak === 'zenith' ? '93.1500' : '-3.1500'}.`); return; }
    let r;
    try { r = stadia({ top: c.sT, bottom: c.sB, middle: c.sM, K: c.sK, C: c.sC, angle, angleKind: ak, units: j.units }); }
    catch (e) { el.innerHTML = need(esc(e instanceof StadiaError ? e.message : 'Those readings could not be read.')); return; }
    const u = unit(j), elev = stadiaElevation(r, c.sZ, c.sHI);
    el.innerHTML = wrap(`<div class="metrics">
      <div class="metric hero"><div><div class="k">Horizontal distance</div><div class="v">${fx(r.horizontal, 2)} ${u}</div></div></div>
      <div class="metric"><div class="k">Rod interval</div><div class="v">${fx(r.intercept, 3)}</div><div class="s">× K ${fx(r.K, 0)}${r.C ? ` + C ${fx(r.C, 2)}` : ''}</div></div>
      ${ak === 'level' ? '' : `<div class="metric"><div class="k">Distance along the sight</div><div class="v">${fx(r.slope, 2)} ${u}</div></div>
      <div class="metric"><div class="k">Vertical difference</div><div class="v">${fxs(r.vertical, 2)} ${u}</div><div class="s">Instrument to the middle hair, α ${formatDMS(r.alpha, 0)}</div></div>`}
      <div class="metric"><div class="k">Middle hair check</div><div class="v">${r.midOk == null ? '—' : r.midOk ? 'Checks' : 'Misread?'}</div>
        <div class="s">(Top + bottom) ÷ 2 = ${fx(r.mean, 3)}${Number.isFinite(r.midDiff) ? `, middle off ${fxs(r.midDiff, 3)}` : ''}</div></div>
      ${Number.isFinite(elev) ? `<div class="metric"><div class="k">Rod point elevation</div><div class="v">${fx(elev, 2)}</div><div class="s">Station + instrument height + V − ${Number.isFinite(r.middle) ? 'middle hair' : 'mean of hairs'}</div></div>` : ''}
    </div>
    ${r.midOk === false ? `<div class="notice">The middle hair is more than ${fx(r.tolerance, 3)} ${u} from the mean of the top and bottom hairs. One of the three readings is probably wrong; read them again.</div>` : ''}
    <p class="hint" style="margin:0">Stadia is good to about 1:300 to 1:1,000, so ${fx(r.horizontal, 0)} ${u} is roughly ±${fx(r.horizontal / 1000, 1)} to ±${fx(r.horizontal / 300, 1)} ${u}.</p>`);
  }
  if (tab === 'convert' && (c.cv || 'brg') === 'brg') {
    const s = String(c.brg || '').trim();
    if (!s) { el.innerHTML = need('Type a bearing such as N45.3015E, or an azimuth such as 225.3015.'); return; }
    const isBrg = /^[A-Za-z]/.test(s);
    const az = parseDirection(s);
    if (!Number.isFinite(az)) {
      el.innerHTML = need(isBrg
        ? 'That does not read as a bearing. Start with N or S, give an angle from 0 to 90, and end with E or W: N45.3015E or S 30 15 00 W.'
        : 'That does not read as an azimuth. Give an angle from 0 to 360: 225.3015 or 225 30 15.');
      return;
    }
    const sd = 1;
    const p = bearingParts(az, sd), back = bearingParts(az + 180, sd);
    const brg = (q) => `${q.ns} ${formatDMS(q.angle, sd)} ${q.ew}`;
    const dueNote = (q) => (q.due ? `Due ${q.due}` : `${q.quadrant} quadrant`);
    const azDMS = formatDMS(p.azimuth, sd);
    const rule = p.due ? `Due ${p.due} is azimuth ${azDMS}` : p.rule === 'bearing'
      ? `In the NE quadrant the azimuth equals the bearing angle: ${azDMS}`
      : `In the ${p.quadrant} quadrant, azimuth = ${p.rule} = ${p.rule.replace('bearing', formatDMS(p.angle, sd))} = ${azDMS}`;
    const azMetric = `<div class="metric${isBrg ? ' hero' : ''}"><div><div class="k">Azimuth</div><div class="v"${isBrg ? '' : ' style="font-size:1rem;white-space:nowrap"'}>${azDMS}</div><div class="s">${toDDMMSS(p.azimuth, sd)} · ${fixed(p.azimuth, 6)}°</div></div></div>`;
    const brgMetric = `<div class="metric${isBrg ? '' : ' hero'}"><div><div class="k">Bearing</div><div class="v" style="white-space:nowrap;font-size:${isBrg ? '1rem' : 'clamp(1.2rem, 6.5vw, 2rem)'}">${brg(p)}</div><div class="s">${dueNote(p)}</div></div></div>`;
    el.innerHTML = wrap(`<div class="metrics">
      ${isBrg ? azMetric + brgMetric : brgMetric + azMetric}
      <div class="metric"><div class="k">Back azimuth</div><div class="v" style="font-size:1rem">${formatDMS(back.azimuth, sd)}</div></div>
      <div class="metric"><div class="k">Back bearing</div><div class="v" style="font-size:1rem;white-space:nowrap">${brg(back)}</div></div>
    </div>
    <p class="hint" style="margin:0">${esc(rule)}. Azimuths run clockwise from north, 0° to 360°.</p>`);
    return;
  }
  if (tab === 'convert') {
    const s = String(c.ang || '').trim();
    if (!s) { el.innerHTML = need('Type an angle or direction.'); return; }
    const isBrg = /^[A-Za-z]/.test(s);
    const v = isBrg ? parseDirection(s) : parseAngle(s);
    if (!Number.isFinite(v)) { el.innerHTML = need('That does not read as an angle. Try 45.3015, 45 30 15 or N45.3015E.'); return; }
    const asDir = v >= 0 && v <= 360;
    el.innerHTML = wrap(`<div class="metrics">
      <div class="metric hero"><div><div class="k">Degrees minutes seconds</div><div class="v">${formatDMS(v, 2)}</div></div></div>
      <div class="metric"><div class="k">Decimal degrees</div><div class="v">${v.toFixed(8)}</div></div>
      <div class="metric"><div class="k">DDD.MMSS</div><div class="v">${toDDMMSS(v, 1)}</div></div>
      <div class="metric"><div class="k">Radians</div><div class="v">${(v * Math.PI / 180).toFixed(9)}</div></div>
      <div class="metric"><div class="k">Gons</div><div class="v">${(v * 400 / 360).toFixed(6)}</div></div>
      ${asDir ? `<div class="metric"><div class="k">As bearing</div><div class="v" style="font-size:1rem">${formatBearing(v, 1)}</div></div>
      <div class="metric"><div class="k">Back direction</div><div class="v" style="font-size:1rem">${fmtDir(j, norm360(v + 180))}</div></div>` : ''}
    </div>`);
  }
}

// ---------- points ----------
// The job's own points: keyed in, measured (traverse, control ties), COGO, or copied
// from a file. Imported files stay in File Explorer; tools still read both.
function viewPoints() {
  const j = job(), cd = j.coordDecimals ?? 3;
  const edit = ui.ptEdit != null ? j.points.find((p) => String(p.name) === String(ui.ptEdit)) : null;
  if (ui.ptEdit != null && !edit) ui.ptEdit = null;
  const counts = groupCounts(j.points);
  const group = ui.ptFilter && counts[ui.ptFilter] ? ui.ptFilter : 'all';
  const shown = filterPoints(j.points, group);
  const v = (x) => (x === '' || x == null ? '' : esc(String(x)));
  const chip = (k, label, n) => `<button class="chip" data-act="pt-filter" data-g="${k}" aria-pressed="${group === k}">${label} <span class="muted">${n}</span></button>`;
  $main.innerHTML = `
  <div class="stack">
    <div class="row between"><div><div class="eyebrow">${j.quick ? 'Quick work' : esc(j.name)}</div><h1>Points</h1>
      <p class="small muted" style="margin:4px 0 0">This job's own points: keyed in, measured, or worked out in COGO.</p></div>
      <div class="row"><button data-act="pts-csv">${inFrame ? 'Get' : 'Download'} CSV</button>${j.points.length ? '<button data-act="pdf" data-kind="pts">Save PDF</button><button data-act="pts-kmz">Save KMZ</button>' : ''}</div></div>
    <div class="panel stack" id="pt-form">
      <h3>${edit ? `Edit point ${esc(edit.name)}` : 'Key in a point'}</h3>
      <div class="grid3 pt-entry">
        <label>Point #<input id="np-p" value="${edit ? v(edit.name) : esc(nextPointNumber(allPoints(j)))}" autocomplete="off" enterkeyhint="next"></label>
        <label>Northing<input id="np-n" class="num" inputmode="decimal" value="${edit ? v(edit.n) : ''}" enterkeyhint="next"></label>
        <label>Easting<input id="np-e" class="num" inputmode="decimal" value="${edit ? v(edit.e) : ''}" enterkeyhint="next"></label>
        <label>Elevation<input id="np-z" class="num" inputmode="decimal" value="${edit ? v(edit.z) : ''}" enterkeyhint="next"></label>
        <label style="grid-column: span 2">Description<input id="np-d" autocapitalize="characters" value="${edit ? v(edit.desc) : ''}" enterkeyhint="done"></label>
      </div>
      <div class="row">${edit
        ? '<button class="primary" data-act="add-pt">Save changes</button><button class="ghost" data-act="pt-cancel">Cancel</button>'
        : '<button class="primary" data-act="add-pt">Add point</button><span class="small muted">The next number fills in for you. Enter moves to the next box.</span>'}</div>
    </div>
    <div class="panel stack">
      <h3>${j.points.length} point${j.points.length === 1 ? '' : 's'} in this job</h3>
      ${j.points.length ? `<div class="row" style="gap:8px;flex-wrap:wrap">${chip('all', 'All', j.points.length)}${GROUPS.filter(([k]) => counts[k]).map(([k, label]) => chip(k, label, counts[k])).join('')}</div>
      <div class="scroll"><table>
        <thead><tr><th>Point</th><th class="n">Northing</th><th class="n">Easting</th><th class="n">Elev</th><th>Description</th><th>Source</th><th></th></tr></thead>
        <tbody>${shown.map((p) => { const i = j.points.indexOf(p); return `<tr><td class="t">${esc(p.name)}</td><td class="n">${fx(p.n, cd)}</td><td class="n">${fx(p.e, cd)}</td><td class="n">${p.z === '' || p.z == null ? '' : fx(Number(p.z), cd)}</td><td class="t">${esc(p.desc)}</td><td class="t small muted">${esc(sourceLabel(p))}</td>
          <td style="white-space:nowrap"><button class="ghost icon-btn" data-act="edit-pt" data-i="${i}" aria-label="Edit point ${esc(p.name)}">✎</button><button class="ghost icon-btn" data-act="del-pt" data-i="${i}" aria-label="Delete point ${esc(p.name)}">✕</button></td></tr>`; }).join('')}</tbody>
      </table></div>` : '<p class="muted" style="margin:0">No points yet. Key one in above, save them from a traverse, control ties or COGO, or copy a file in from File Explorer.</p>'}
    </div>
    <p class="small muted" style="margin:0">Imported CSV and collector files are kept in <a href="#files">File Explorer</a>, under Reference on the Tools screen. Tools can still use their point numbers.</p>
  </div>`;
  if (edit) document.getElementById('np-n')?.focus();
}

// Saves the Points form: a new keyed-in point, or changes to the one being edited.
function savePointForm() {
  const j = job();
  const p = { name: val('np-p').trim(), n: num(val('np-n')), e: num(val('np-e')), z: val('np-z') === '' ? '' : num(val('np-z')), desc: val('np-d') };
  if (!p.name || !Number.isFinite(p.n) || !Number.isFinite(p.e)) { toast('Point #, northing and easting are needed'); return; }
  if (p.z !== '' && !Number.isFinite(p.z)) { toast('Elevation is not a number'); return; }
  const was = ui.ptEdit;
  if (was != null) {
    // Editing: a renamed point replaces the old entry, and keeps where it came from
    const old = j.points.findIndex((x) => String(x.name) === String(was));
    const keep = old >= 0 ? j.points[old] : {};
    if (old >= 0 && String(was) !== p.name) j.points.splice(old, 1);
    upsertPoints([{ ...keep, ...p }]);
    ui.ptEdit = null;
    toast(`Point ${p.name} saved`);
  } else {
    const r = upsertPoints([{ ...p, src: 'key' }]);
    toast(r.added ? `Point ${p.name} added` : `Point ${p.name} updated`);
  }
  viewPoints();
  document.getElementById('np-n')?.focus();
}

function upsertPoints(pts) {
  const j = job();
  let added = 0, replaced = 0;
  for (const p of pts) {
    const i = j.points.findIndex((x) => String(x.name) === String(p.name));
    if (i >= 0) { j.points[i] = { ...j.points[i], ...p }; replaced++; } else { j.points.push(p); added++; }
  }
  persist(true);
  return { added, replaced };
}

// ---------- events ----------
$main.addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-act], button[data-seg]');
  if (!btn) return;
  const j = ui.view === 'jobedit' ? editJob() : job(), t = trav();

  if (btn.dataset.seg) {
    const name = btn.dataset.seg, val = btn.dataset.val;
    if (ui.view === 'job') { j[name] = val; persist(true); viewJob(); return; }
    if (ui.view === 'newjob') { ui.newJob[name] = val; persist(); viewNewJob(); return; }
    if (ui.view === 'traverse') {
      t[name] = val;
      if (name === 'kind' && val === 'connecting' && t.method === 'interior') t.method = 'anglesRight';
      persist(); viewTraverse(); return;
    }
    if (ui.view === 'level') { lev()[name] = val; persist(); viewLevel(); return; }
    if (ui.view === 'sewer') { sew()[name] = val; persist(); viewSewer(); return; }
    if (ui.view === 'cogo') { ui.cogo[name] = val; persist(); viewCogo(); return; }
  }

  switch (btn.dataset.act) {
    case 'new-job': ui.newJob = {}; go('newjob'); break;
    case 'edit-job': ui.editId = btn.dataset.id; go('jobedit'); break;
    case 'del-example': {
      for (const x of data.jobs.filter((y) => y.example)) x.photos.forEach((ph) => photos.deletePhoto(ph.id).catch(() => {}));
      data.jobs = data.jobs.filter((y) => !y.example); if (!job()) ui.jobId = quick.id;
      persist(true); viewJobs(); toast('Example job removed'); break;
    }
    case 'job-file': {
      const name = `${jobTitle(j).replace(/[^\w-]+/g, '_')}.json`;
      try {
        const { text, missing } = await makeBundle([j], photos.getPhoto);
        offerFile(name, text, 'application/json');
        if (missing) toast(`${missing} photo${missing === 1 ? ' was' : 's were'} not on this device, so not in the file`);
      } catch (err) { toast(err.message || 'The job file could not be made'); }
      break;
    }
    case 'open-job': { ui.jobId = btn.dataset.id; const oj = job(); if (oj) oj.used = new Date().toISOString(); persist(true); go('job'); break; }
    case 'tiles-edit': editTiles = true; viewJob(); break;
    case 'tiles-done': editTiles = false; viewJob(); break;
    case 'tiles-reset': delete ui.tileOrder; persist(true); viewJob(); toast('Tools back in the default order'); break;
    case 'tile-up': case 'tile-down': {
      const tiles = [...document.querySelectorAll('#tools .tool[data-key]')].map((el) => el.dataset.key);
      const key = btn.dataset.key, act = btn.dataset.act;
      saveTileOrder(moveTile(tiles, key, act === 'tile-up' ? -1 : 1), homeTiles);
      viewJob();
      document.querySelector(`#tools [data-act="${act}"][data-key="${key}"]`)?.focus();
      break;
    }
    case 'nav': if (btn.dataset.tagto != null) ui.photoTag = btn.dataset.tagto; if (btn.dataset.view === 'files') filesState.open = ''; go(btn.dataset.view); break;
    case 'new-trav': {
      const nt = store.newTraverse(`Traverse ${j.traverses.length + 1}`);
      j.traverses.push(nt); ui.travId = nt.id; persist(true); go('traverse'); break;
    }
    case 'open-trav': ui.travId = btn.dataset.id; go('traverse'); break;
    case 'ask-del-job':
      document.getElementById('del-job').innerHTML = `<span class="row"><span class="small">Delete "${esc(j.name)}"?</span><button class="primary" data-act="del-job">Yes, delete</button><button data-act="cancel">Cancel</button></span>`; break;
    case 'del-job': j.photos.forEach((ph) => photos.deletePhoto(ph.id).catch(() => {})); data.jobs = data.jobs.filter((x) => x.id !== j.id); if (!job()) ui.jobId = quick.id; persist(true); go('jobs'); toast('Job deleted'); break;
    case 'cancel': render(); break;
    case 'add-row': {
      const last = t.rows[t.rows.length - 1];
      const nextName = String((parseInt(last?.to, 10) || t.rows.length + 1) + 1);
      if (t.kind === 'loop' && last) { last.to = String(parseInt(t.rows[t.rows.length - 2]?.to, 10) + 1 || t.rows.length + 1); }
      t.rows.push({ to: t.kind === 'loop' ? t.startName : nextName, angle: '', dir: '', dist: '' });
      persist(); viewTraverse();
      const ins = document.querySelectorAll(`[data-row="${t.rows.length - 1}"]`);
      ins[1]?.focus();
      break;
    }
    case 'del-row': if (t.rows.length > 1) { t.rows.splice(+btn.dataset.i, 1); persist(); viewTraverse(); } break;
    case 'ask-del-trav':
      btn.outerHTML = `<span class="row"><span class="small">Delete "${esc(t.name)}"?</span><button class="primary" data-act="del-trav">Yes, delete</button><button data-act="cancel">Cancel</button></span>`; break;
    case 'del-trav': j.traverses = j.traverses.filter((x) => x.id !== t.id); ui.travId = null; persist(true); go('job'); break;
    case 'save-pts': if (lastResult) { const r = upsertPoints(adjustedPoints().map((p) => ({ name: p.name, n: +p.n.toFixed(6), e: +p.e.toFixed(6), z: '', desc: `TRAV ${t.name}`, src: 'trav' }))); toast(`${r.added} added, ${r.replaced} updated`); } break;
    case 'csv': if (lastResult) offerFile(`${t.name.replace(/[^\w-]+/g, '_')}.csv`, pointsToCSV(adjustedPoints(), j.coordDecimals ?? 3), 'text/csv'); break;
    case 'copy-report': copyText(reportText(), 'Report copied'); break;
    case 'print': window.print(); break;
    case 'new-lev': {
      const nl = store.newLevel(`Level run ${j.levels.length + 1}`);
      j.levels.push(nl); ui.levId = nl.id; persist(true); go('level'); break;
    }
    case 'open-lev': ui.levId = btn.dataset.id; go('level'); break;
    case 'lev-side': {
      // A side shot is read from the current setup, so it goes above the next (or closing) point
      const l = lev(), last = l.rows.at(-1);
      const at = l.rows.length > 1 && !levSide(last) && !filled(last.bs) ? l.rows.length - 1 : l.rows.length;
      l.rows.splice(at, 0, levRow('', { side: true })); persist(); viewLevel();
      document.getElementById(`lr${at}-sta`)?.focus();
      break;
    }
    case 'lev-close': {
      const l = lev(), sta = l.kind === 'loop' ? l.rows[0].sta || 'BM' : '';
      let last = l.rows.at(-1);
      if (levSide(last) || filled(last.bs) || l.rows.length === 1) l.rows.push(last = levRow(''));
      last.sta = sta; last.close = true; persist(); viewLevel();
      document.getElementById(`lr${l.rows.length - 1}-${sta ? 'fs' : 'sta'}`)?.focus();
      break;
    }
    case 'del-lrow': {
      const l = lev(), i = +btn.dataset.i;
      // One line has a lot riding on it in the field, so a line with readings asks first
      if (levRead(l.rows[i]) && !btn.dataset.sure) { btn.dataset.sure = '1'; btn.textContent = 'Remove?'; btn.classList.add('danger'); break; }
      l.rows.splice(i, 1); persist(); viewLevel(); break;
    }
    case 'ask-del-lev':
      btn.outerHTML = `<span class="row"><span class="small">Delete "${esc(lev().name)}"?</span><button class="primary" data-act="del-lev">Yes, delete</button><button data-act="cancel">Cancel</button></span>`; break;
    case 'del-lev': j.levels = j.levels.filter((x) => x.id !== ui.levId); ui.levId = null; persist(true); go('job'); break;
    case 'lev-csv': if (lastLevel) offerFile(`${lev().name.replace(/[^\w-]+/g, '_')}_levels.csv`, ['Station,Elevation,Adjusted elevation,Note', ...lastLevel.rows.map((x) => [x.sta, fixed(x.elev, 3), fixed(x.adjElev, 3), x.desc].map((c) => /[",]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : c).join(','))].join('\n'), 'text/csv'); break;
    case 'lev-report': copyText(levelReportText(), 'Report copied'); break;
    case 'lev-pts': {
      if (!lastLevel) break;
      let n = 0;
      lastLevel.rows.forEach((x) => { const p = j.points.find((q) => String(q.name) === x.sta); if (p) { p.z = +x.adjElev.toFixed(4); n++; } });
      persist(true); toast(n ? `${n} point elevation${n === 1 ? '' : 's'} updated` : 'No job points share these station names'); break;
    }
    case 'new-sew': {
      const nx = store.newSewer(`Sewer sheet ${j.sewers.length + 1}`);
      j.sewers.push(nx); ui.sewId = nx.id; persist(true); go('sewer'); break;
    }
    case 'open-sew': ui.sewId = btn.dataset.id; go('sewer'); break;
    case 'add-st': {
      const x = sew();
      const last = x.structures[x.structures.length - 1];
      // Every structure needs its measure down to invert before the next one is started
      const missing = x.structures.findIndex((st) => !String(st.sump ?? '').trim() || !Number.isFinite(parseMeasure(st.sump, j.units)));
      if (missing >= 0) {
        const f = document.getElementById(`st${missing}-sump`);
        f?.setAttribute('aria-invalid', 'true'); f?.scrollIntoView({ block: 'center' }); f?.focus();
        toast(`Enter the measure down to invert for ${x.structures[missing].name || 'this structure'} first`);
        break;
      }
      const m = last && String(last.name).match(/^(.*?)(\d+)$/);
      const name = m ? `${m[1]}${+m[2] + 1}` : `MH-${x.structures.length + 1}`;
      const st = store.newStructure(name);
      if (last) {
        // Link the two structures both ways so the run shows up
        const back = last.pipes.find((q) => !String(q.to).trim()) || (last.pipes.push(store.newPipe()), last.pipes[last.pipes.length - 1]);
        back.to = name;
        st.type = last.type; st.pipes[0].to = last.name; st.pipes[0].size = last.pipes[0]?.size || ''; st.pipes[0].material = last.pipes[0]?.material || ''; }
      x.structures.push(st); persist(); viewSewer();
      document.getElementById(`st${x.structures.length - 1}-sump`)?.focus();
      break;
    }
    case 'del-st': { const x = sew(); if (x.structures.length > 1) { x.structures.splice(+btn.dataset.i, 1); persist(); viewSewer(); } break; }
    case 'add-pipe': { sew().structures[+btn.dataset.i].pipes.push(store.newPipe()); persist(); viewSewer(); break; }
    case 'del-pipe': { const st = sew().structures[+btn.dataset.i]; st.pipes.splice(+btn.dataset.p, 1); persist(); viewSewer(); break; }
    case 'ask-del-sew':
      btn.outerHTML = `<span class="row"><span class="small">Delete "${esc(sew().name)}"?</span><button class="primary" data-act="del-sew">Yes, delete</button><button data-act="cancel">Cancel</button></span>`; break;
    case 'del-sew': j.sewers = j.sewers.filter((x) => x.id !== ui.sewId); ui.sewId = null; persist(true); go('job'); break;
    case 'jump-sheet': document.getElementById(btn.dataset.target || 'results')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); break;
    case 'sew-report': copyText(sewerReportText(), 'Sheet copied'); break;
    case 'sew-csv': {
      const { reduced } = reduceSewer();
      const q = (c) => (/[",]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : c);
      const rows = ['Structure,Type,Rim,Direction,Size,Material,Measure down,Invert,To,Notes'];
      reduced.forEach((r, si) => r.pipes.forEach((p) => rows.push([r.name, structureLabel(sew().structures[si].type), Number.isFinite(r.rim) ? fixed(r.rim, 3) : '', p.dir, p.size, p.material, Number.isFinite(p.mdValue) ? fixed(p.mdValue, 3) : '', Number.isFinite(p.invert) ? fixed(p.invert, 3) : '', p.to, p.notes].map(q).join(','))));
      offerFile(`${sew().name.replace(/[^\w-]+/g, '_')}.csv`, rows.join('\n'), 'text/csv'); break;
    }
    case 'note-chip': {
      ui.noteTag = ui.noteTag === btn.dataset.tag ? '' : btn.dataset.tag;
      const ta = document.getElementById('note-text');
      ui.noteDraft = ta?.value || '';
      persist(); viewNotes();
      const t2 = document.getElementById('note-text'); t2?.focus(); t2?.setSelectionRange(t2.value.length, t2.value.length);
      break;
    }
    case 'add-note': addNote(); break;
    case 'edit-note': {
      const n = j.notes.find((x) => x.id === btn.dataset.id);
      const box = btn.closest('.note');
      box.querySelector('.note-body').innerHTML = `<textarea id="edit-${esc(n.id)}" style="min-height:70px;font-family:var(--f-body);font-size:16px">${esc(n.text)}</textarea><div class="row" style="margin-top:6px"><button class="primary" data-act="save-note" data-id="${esc(n.id)}">Save</button><button data-act="cancel">Cancel</button></div>`;
      document.getElementById(`edit-${n.id}`).focus();
      break;
    }
    case 'save-note': { const n = j.notes.find((x) => x.id === btn.dataset.id); n.text = val(`edit-${n.id}`); persist(true); viewNotes(); break; }
    case 'del-note': {
      if (btn.dataset.sure) { j.notes = j.notes.filter((x) => x.id !== btn.dataset.id); persist(true); viewNotes(); }
      else { btn.dataset.sure = '1'; btn.textContent = 'Delete?'; btn.classList.add('danger'); }
      break;
    }
    case 'pdf': openPdfDialog(btn.dataset.kind); break;
    case 'copy-notes': copyText(notesToText(j.notes, j.quick ? 'TOPOGRAPHICAL DAILY FIELD NOTES' : `TOPOGRAPHICAL DAILY FIELD NOTES - ${j.name}${j.client ? ' (' + j.client + ')' : ''}`, unit(j)), 'Notes copied'); break;
    case 'notes-file': offerFile(`field_notes_${new Date().toISOString().slice(0, 10)}.txt`, notesToText(j.notes, j.quick ? 'TOPOGRAPHICAL DAILY FIELD NOTES' : `TOPOGRAPHICAL DAILY FIELD NOTES - ${j.name}`, unit(j))); break;
    case 'new-tie': {
      const m = j.ties.length ? String(j.ties[j.ties.length - 1].name).match(/^(.*?)(\d+)$/) : null;
      const c = store.newControl(m ? `${m[1]}${+m[2] + 1}` : `CP-${j.ties.length + 1}`);
      j.ties.push(c); ui.tieId = c.id; persist(true); viewTies(); document.getElementById('cp-name')?.select(); break;
    }
    case 'open-tie': ui.tieId = btn.dataset.id; persist(); viewTies(); break;
    case 'add-tie-row': cpt2().ties.push(store.newTie()); persist(); viewTies(); document.getElementById(`tie${cpt2().ties.length - 1}-obj`)?.focus(); break;
    case 'del-tie-row': cpt2().ties.splice(+btn.dataset.i, 1); persist(); viewTies(); break;
    case 'ask-del-tie':
      btn.outerHTML = `<span class="row"><span class="small">Delete point "${esc(cpt2().name)}"?</span><button class="primary" data-act="del-tie">Yes, delete</button><button data-act="cancel">Cancel</button></span>`; break;
    case 'del-tie': j.ties = j.ties.filter((x) => x.id !== ui.tieId); ui.tieId = null; persist(true); viewTies(); break;
    case 'copy-tie': copyText(tieSheetText(cpt2(), { units: unit(j), dirMode: j.dirMode, jobLine: j.quick ? '' : `Job: ${j.name}` }), 'Tie sheet copied'); break;
    case 'tie-save-pt': {
      const c = cpt2();
      const r = upsertPoints([{ name: c.name, n: num(c.n), e: num(c.e), z: c.z === '' ? '' : num(c.z), desc: `CP ${c.mark}`.toUpperCase(), src: 'tie' }]);
      toast(r.added ? `Point ${c.name} saved` : `Point ${c.name} updated`); break;
    }
    case 'cp-gps': {
      const c = cpt2();
      btn.disabled = true; btn.lastChild.textContent = 'Getting location…';
      getFix().then((g) => {
        c.geo = g; persist(true);
        if (cpt2() === c && ui.view === 'ties') {
          const inp = document.getElementById('cp-geo'); if (inp) { inp.value = formatLatLon(g); inp.removeAttribute('aria-invalid'); }
          const acc = document.getElementById('cp-geo-acc'); if (acc) acc.textContent = accuracyText(g, unit(j));
          renderTieResults();
        }
        toast(isRough(g) ? `Location saved, but it is rough (${accuracyText(g, unit(j))})` : 'Location saved');
      }).catch((e) => toast(e.message)).finally(() => { btn.disabled = false; btn.lastChild.textContent = 'Use my location'; });
      break;
    }
    case 'ph-csv': offerFile(`${j.quick ? 'site' : j.name.replace(/[^\w-]+/g, '_')}_photo_log.csv`, photosToCSV(j.photos, unit(j)), 'text/csv'); break;
    case 'ph-filter': ui.photoFilter = btn.dataset.tag; persist(); viewPhotos(); break;
    case 'view-photo': showPhoto(btn.dataset.id); break;
    case 'cogo-tab': ui.cogoTab = btn.dataset.tab; persist(); viewCogo(); break;
    case 'cogo-save': {
      const name = String(ui.cogo.newP || '').trim();
      if (!name) { toast('Type a new point # first'); document.getElementById('c-newP')?.focus(); break; }
      const r = upsertPoints([{ name, n: +btn.dataset.n, e: +btn.dataset.e, z: '', desc: 'COGO', src: 'cogo' }]);
      toast(r.added ? `Point ${name} saved` : `Point ${name} updated`);
      const nn = parseInt(name, 10); if (Number.isFinite(nn) && String(nn) === name) { ui.cogo.newP = String(nn + 1); }
      persist(); viewCogo(); break;
    }
    case 'add-pt': savePointForm(); break;
    case 'edit-pt': { const p = j.points[+btn.dataset.i]; if (p) { ui.ptEdit = String(p.name); viewPoints(); window.scrollTo?.(0, 0); } break; }
    case 'pt-cancel': ui.ptEdit = null; viewPoints(); break;
    case 'pt-filter': ui.ptFilter = btn.dataset.g; viewPoints(); break;
    case 'del-pt': { const p = j.points[+btn.dataset.i]; j.points.splice(+btn.dataset.i, 1); if (p && String(p.name) === String(ui.ptEdit)) ui.ptEdit = null; persist(true); viewPoints(); break; }
    case 'pts-kmz': openKmz(j.points, j.quick ? 'Points' : j.name, ''); break;
    case 'pts-csv': offerFile(`${j.name.replace(/[^\w-]+/g, '_')}_points.csv`, pointsToCSV(j.points, j.coordDecimals ?? 3), 'text/csv'); break;
  }
});
function addNote() {
  const j = job();
  const text = val('note-text');
  if (!text) { toast('Type a note first'); document.getElementById('note-text')?.focus(); return; }
  const note = { id: store.uid(), time: new Date().toISOString(), tag: ui.noteTag || '', text };
  j.notes.push(note);
  ui.noteDraft = ''; ui.noteTag = '';
  if (gpsOn()) attachFix(getFix(), [note], 'Note');
  persist(true); viewNotes(); toast('Note added');
}
const val = (id) => (document.getElementById(id)?.value ?? '').trim();

$main.addEventListener('input', (e) => {
  const el = e.target;
  const j = job(), t = trav();
  if (el.dataset.nj) { (ui.newJob = ui.newJob || {})[el.dataset.nj] = el.value; persist(); return; }
  if (el.id === 'job-q') {
    ui.jobQ = el.value; const pos = el.selectionStart; viewJobs();
    const q = document.getElementById('job-q'); q.focus(); q.setSelectionRange(pos, pos); return;
  }
  if (el.dataset.job) {
    const k = el.dataset.job;
    const jj = ui.view === 'jobedit' ? editJob() : j;
    jj[k] = el.tagName === 'SELECT' ? Number(el.value) : el.value;
    persist();
    if (el.tagName === 'SELECT') viewJob();
    return;
  }
  if (el.dataset.t) {
    t[el.dataset.t] = el.value; persist();
    if (el.dataset.t === 'startName') {
      // keep the From column and the loop's last To in step
      document.querySelectorAll('.entry tbody tr').forEach((tr, i) => { if (i === 0) tr.children[1].textContent = el.value; });
      if (t.kind === 'loop') { const last = document.getElementById(`r${t.rows.length - 1}-to`); if (last) last.value = el.value; }
    }
    renderResults(); return;
  }
  if (el.dataset.row) {
    const i = +el.dataset.row;
    t.rows[i][el.dataset.f] = el.value; persist();
    if (el.dataset.f === 'to') { const tr = document.querySelectorAll('.entry tbody tr')[i + 1]; if (tr) tr.children[1].textContent = el.value; }
    renderResults(); return;
  }
  if (el.dataset.l) {
    lev()[el.dataset.l] = el.value; persist();
    if (el.tagName === 'SELECT') { viewLevel(); return; }
    renderLevelResults(); return;
  }
  if (el.dataset.lrow) {
    const l = lev(), i = +el.dataset.lrow;
    l.rows[i][el.dataset.f] = el.value;
    if (el.dataset.f === 'bs' && growLevel(l)) document.getElementById('lv-rows').insertAdjacentHTML('beforeend', levelLine(l, l.rows.at(-1), l.rows.length - 1));
    if (el.dataset.f === 'sta' && !el.closest('.lv-side')) el.style.cssText = staSize(el.value);
    if (i === 0 && el.dataset.f === 'sta' && l.kind === 'loop') document.getElementById('lv-close').textContent = `Close on ${el.value || 'BM'}`;
    persist();
    renderLevelResults(); return;
  }
  if (el.id === 'note-text') { ui.noteDraft = el.value; persist(); return; }
  if (el.id === 'ph-tag') { ui.photoTag = el.value; persist(); return; }
  if (el.id === 'ph-cap') { ui.photoCap = el.value; persist(); return; }
  if (el.id === 'cp-geo') {
    const c = cpt2(), t = el.value.trim();
    const p = parseLatLon(t);
    el.setAttribute('aria-invalid', !!t && !p);
    if (!t) delete c.geo;
    else if (p && !(c.geo && formatLatLon(c.geo) === formatLatLon(p))) c.geo = cleanFix(p, { src: 'typed' });
    const acc = document.getElementById('cp-geo-acc'); if (acc) acc.textContent = c.geo ? accuracyText(c.geo, unit(j)) : '';
    persist(); renderTieResults(); return;
  }
  if (el.id === 'gps-tag') return;
  if (el.dataset.cp) {
    const c = cpt2();
    c[el.dataset.cp] = el.value;
    if (el.dataset.cp === 'name') {
      const p = findPoint(j, el.value);
      if (p) {
        for (const [k, v] of [['n', p.n], ['e', p.e], ['z', p.z]]) { c[k] = v === '' || v == null ? c[k] : String(v); const inp = document.getElementById(`cp-${k}`); if (inp) inp.value = c[k]; }
      }
      const h = document.querySelector('#main h1'); if (h) h.textContent = `Point ${el.value}`;
    }
    persist(); renderTieResults(); return;
  }
  if (el.dataset.tie) {
    const i = +el.dataset.tie, t = cpt2().ties[i];
    t[el.dataset.f] = el.value;
    if (el.dataset.f === 'pt') {
      const p = findPoint(j, el.value);
      if (p) {
        for (const k of ['n', 'e']) { if (p[k] !== '' && p[k] != null) t[k] = String(p[k]); const inp = document.getElementById(`tie${i}-${k}`); if (inp) inp.value = t[k] || ''; }
        if (!String(t.object || '').trim() && p.desc) { t.object = String(p.desc); const o = document.getElementById(`tie${i}-obj`); if (o) o.value = t.object; }
      }
    }
    persist(); renderTieResults(); return;
  }
  if (el.dataset.sw) { sew()[el.dataset.sw] = el.value; persist(); return; }
  if (el.dataset.st) {
    const st = sew().structures[+el.dataset.st];
    if (el.dataset.p != null) st.pipes[+el.dataset.p][el.dataset.f] = el.value;
    else {
      if (el.dataset.f === 'name') {
        // Keep pipes elsewhere pointing at this structure when it is renamed
        const old = st.name;
        sew().structures.forEach((o) => o.pipes.forEach((p) => { if (p.to && p.to.trim().toUpperCase() === String(old).trim().toUpperCase()) p.to = el.value; }));
        document.querySelectorAll('[data-f="to"]').forEach((inp) => { const [a, b] = [+inp.dataset.st, +inp.dataset.p]; inp.value = sew().structures[a].pipes[b].to; });
      }
      st[el.dataset.f] = el.value;
    }
    persist(); renderSewerResults(); return;
  }
  if (el.dataset.c) {
    const k = el.dataset.c;
    ui.cogo[k] = el.value;
    // Point # typed: fill coordinates from saved points
    if (/^[ab]P$/.test(k)) {
      const id = k[0];
      const p = findPoint(j, el.value);
      if (p) {
        ui.cogo[id + 'N'] = String(p.n); ui.cogo[id + 'E'] = String(p.e);
        document.getElementById(`${id}-n`).value = p.n; document.getElementById(`${id}-e`).value = p.e;
      }
    }
    persist(); renderCogo();
  }
});

$main.addEventListener('change', (e) => {
  const el = e.target;
  if ((el.id === 'ph-camera' || el.id === 'ph-pick') && el.files?.length) addPhotos([...el.files], el.id === 'ph-camera');
  if (el.id === 'gps-tag') {
    ui.gpsTag = el.checked; persist(true);
    // Ask now, so the permission prompt shows up here and not after a note or photo.
    if (el.checked) getFix().then((g) => toast(`Location is on (${accuracyText(g, unit(job())) || 'accuracy unknown'})`)).catch((e) => { toast(e.message); });
  }
});

// The ✕ on a level line shows only while that line is in use, so pressing it must
// not take the focus away and hide it before the click lands.
$main.addEventListener('mousedown', (e) => { if (e.target.closest('.lv-x')) e.preventDefault(); });

// Enter moves to the next input in the course table, like a data collector
$main.addEventListener('keydown', (e) => {
  if (e.target.id === 'note-text' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); addNote(); return; }
  if (e.key === 'Enter' && e.target.matches('#new-job-form input[data-nj]')) {
    // New job form: Enter steps through the boxes; Start job from the last one
    e.preventDefault();
    const box = [...document.querySelectorAll('#new-job-form input[data-nj]')], i = box.indexOf(e.target);
    if (i < box.length - 1) box[i + 1].focus(); else createJobFromForm();
    return;
  }
  if (e.key === 'Enter' && e.target.matches('.pt-entry input')) {
    // Points form: Enter steps through the boxes and saves from the last one
    e.preventDefault();
    const box = [...document.querySelectorAll('.pt-entry input')], i = box.indexOf(e.target);
    if (i < box.length - 1) box[i + 1].focus(); else savePointForm();
    return;
  }
  if (e.key === 'Enter' && e.target.matches('.lv-page input')) {
    // Level run: Enter follows the order the rod is read, FS on a point and then its BS,
    e.preventDefault();
    // and the closing point goes on to the boxes in the closing sums.
    const rows = lev().rows, end = rows.length - 1;
    const done = end > 0 && !filled(rows[end].bs) && !levSide(rows[end]) && !isTurningPoint(rows[end].sta);
    const order = ['l-se', ...rows.flatMap((r, i) => [`lr${i}-fs`, `lr${i}-is`, ...(done && i === end ? [] : [`lr${i}-bs`])]), 'l-ee', 'l-len'].filter((id) => document.getElementById(id)?.offsetParent);
    const id = e.target.id, line = /^lr\d+-/.exec(id)?.[0];
    const next = order.includes(id) ? order[order.indexOf(id) + 1] : order.find((x) => line && x.startsWith(line));
    if (next) document.getElementById(next).focus(); else e.target.blur();
    return;
  }
  if (e.key !== 'Enter' || !e.target.matches('.entry input')) return;
  e.preventDefault();
  const all = [...document.querySelectorAll('.entry input:not([readonly])')];
  const i = all.indexOf(e.target);
  if (i >= 0 && i < all.length - 1) all[i + 1].focus();
  else document.querySelector('[data-act="add-row"]')?.click();
});

// New job form: Start job (or Enter in the last box) creates it; Enter in other boxes moves on.
$main.addEventListener('submit', (e) => { if (e.target.id === 'new-job-form') { e.preventDefault(); createJobFromForm(); } });

initBackup({ data, save: () => persist(true), toast, offerFile });
render();
startMotion($main);
