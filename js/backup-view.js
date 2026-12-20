// Back up and restore: the panel on the Jobs screen, the cloud button in the
// header, and automatic Google Drive backup while signed in.
import * as store from './store.js';
import * as photoStore from './photos.js';
import { makeBundle, readBundle, mergeJobs, photoIds } from './bundle.js';
import { drive, SCOPE, AuthError } from './gdrive.js';
import { GOOGLE_CLIENT_ID } from './cloud-config.js';

const KEY = 'surveybuddy.cloud';
const AUTO_DELAY = 30000; // wait for a pause in typing before backing up
const ORIGIN = typeof location !== 'undefined' ? location.origin : '';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- settings kept on this device ----------
function loadCfg() {
  let c = {};
  try { c = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { /* blocked storage */ }
  if (!c.device) c.device = `${deviceKind()} ${Math.random().toString(36).slice(2, 6)}`;
  if (c.auto == null) c.auto = true;
  return c;
}
const cfg = loadCfg();
const saveCfg = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch { /* blocked storage */ } };
saveCfg();

function deviceKind() {
  const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Android phone' : 'Android tablet';
  if (/Windows/.test(ua)) return 'Windows PC';
  if (/Macintosh/.test(ua)) return 'Mac';
  if (/CrOS/.test(ua)) return 'Chromebook';
  if (/Linux/.test(ua)) return 'Linux PC';
  return 'Computer';
}

export const clientId = () => (GOOGLE_CLIENT_ID || cfg.clientId || '').trim();
const tokenValid = () => cfg.token && cfg.tokenExp && Date.now() < cfg.tokenExp - 60000;

// ---------- Google sign-in (Google Identity Services token model) ----------
let gisPromise = null;
function loadGis() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (gisPromise) return gisPromise;
  gisPromise = new Promise((resolve, reject) => {
    const s = Object.assign(document.createElement('script'), { src: 'https://accounts.google.com/gsi/client', async: true });
    s.onload = () => resolve();
    s.onerror = () => { gisPromise = null; reject(new Error('Could not reach Google. Check your signal and try again.')); };
    document.head.appendChild(s);
  });
  return gisPromise;
}

/** Ask Google for a token. Must start from a tap, because it may open a popup. */
async function signIn() {
  if (!clientId()) throw new Error('Set up Google Drive first.');
  await loadGis();
  return new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId(),
      scope: SCOPE,
      callback: (r) => {
        if (r.error || !r.access_token) { reject(new Error(r.error_description || 'Google sign-in did not finish.')); return; }
        if (!window.google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) { reject(new Error('Drive access was not allowed, so backup cannot save files. Connect again and tick the Drive box.')); return; }
        Object.assign(cfg, { token: r.access_token, tokenExp: Date.now() + (Number(r.expires_in) || 3600) * 1000, connected: true });
        saveCfg();
        resolve(r.access_token);
      },
      error_callback: (e) => reject(new Error(e?.type === 'popup_closed' ? 'Sign-in window was closed.' : e?.type === 'popup_failed_to_open' ? 'The sign-in window was blocked. Allow pop-ups for this site and try again.' : 'Google sign-in did not finish.')),
    });
    client.requestAccessToken({ prompt: cfg.connected ? '' : 'consent' });
  });
}

const getToken = async () => { if (tokenValid()) return cfg.token; throw new AuthError('Google sign-in expired. Tap Connect again.'); };
const gd = drive({ getToken });

/**
 * For Import from Drive: a token (signing in if needed, so call it from a tap)
 * and the same Drive client the backup uses. Same scope, so no new consent.
 */
export async function driveToken() { return tokenValid() ? cfg.token : signIn(); }
export const driveClient = () => gd;

function disconnect() {
  if (cfg.token) { try { window.google?.accounts?.oauth2?.revoke(cfg.token, () => {}); } catch { /* best effort */ } }
  Object.assign(cfg, { token: '', tokenExp: 0, connected: false });
  saveCfg();
}

// ---------- state shared by the panel and header button ----------
let ctx = null;          // { data, save, toast, offerFile }
let busy = '';           // what's running, shown to the person
let lastError = '';
let snaps = null;        // Drive snapshots once listed
let confirmId = '';      // snapshot waiting for "Yes, restore"
let autoTimer = null;

const jobsSig = (data) => { const s = JSON.stringify(data.jobs); let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return `${s.length}:${h}`; };
const dirty = () => ctx && cfg.sig !== jobsSig(ctx.data);

function ago(iso) {
  if (!iso) return 'never';
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return new Date(iso).toLocaleDateString();
}

function refresh() {
  const el = document.getElementById('backup-panel');
  if (el) el.innerHTML = panelHTML();
  paintStatus();
}

function setBusy(msg) { busy = msg; refresh(); }

async function backupNow({ quiet = false } = {}) {
  if (!ctx || busy) return;
  lastError = '';
  try {
    if (!tokenValid()) {
      if (quiet) return; // auto backup never opens a popup
      setBusy('Signing in to Google…');
      await signIn();
    }
    setBusy('Backing up to Google Drive…');
    const data = ctx.data;
    const sig = jobsSig(data);
    const r = await gd.backup({
      jobsText: store.exportJSON({ jobs: data.jobs }),
      device: cfg.device,
      date: new Date().toLocaleDateString('en-CA'), // YYYY-MM-DD, local day
      photos: photoIds(data.jobs),
      getPhoto: photoStore.getPhoto,
      onProgress: (i, n) => { busy = `Uploading photo ${i} of ${n}…`; refresh(); },
    });
    Object.assign(cfg, { lastBackup: new Date().toISOString(), sig, photosInDrive: r.photosInDrive });
    saveCfg();
    snaps = null;
    busy = '';
    refresh();
    if (!quiet) ctx.toast(`Backed up to Google Drive${r.photosSent ? ` with ${r.photosSent} new photo${r.photosSent === 1 ? '' : 's'}` : ''}`);
  } catch (e) {
    busy = '';
    if (e instanceof AuthError) { cfg.token = ''; saveCfg(); }
    lastError = e.message || 'Backup did not finish.';
    refresh();
    if (!quiet) ctx.toast(lastError);
  }
}

async function listSnaps() {
  lastError = '';
  try {
    if (!tokenValid()) { setBusy('Signing in to Google…'); await signIn(); }
    setBusy('Looking for backups in Drive…');
    snaps = await gd.snapshots();
  } catch (e) {
    if (e instanceof AuthError) { cfg.token = ''; saveCfg(); }
    lastError = e.message || 'Could not list backups.';
  }
  busy = '';
  refresh();
}

async function restoreFrom(fileId) {
  lastError = '';
  try {
    if (!tokenValid()) { setBusy('Signing in to Google…'); await signIn(); }
    setBusy('Downloading backup…');
    const r = await gd.restore({
      fileId,
      hasPhoto: async (id) => { try { return !!(await photoStore.getPhoto(id))?.blob; } catch { return false; } },
      onProgress: (i, n) => { busy = `Downloading photo ${i} of ${n}…`; refresh(); },
    });
    await finishRestore(r.jobs, r.photos);
  } catch (e) {
    busy = '';
    if (e instanceof AuthError) { cfg.token = ''; saveCfg(); }
    lastError = e.message || 'Restore did not finish.';
    refresh();
  }
}

/** Save photos, merge jobs, then reload so every screen picks up the restored jobs. */
async function finishRestore(jobs, pics) {
  setBusy('Saving restored photos…');
  let saved = 0;
  for (const [id, rec] of pics) { try { await photoStore.putPhoto(id, rec); saved++; } catch { /* storage full */ } }
  const n = mergeJobs(ctx.data, jobs);
  ctx.save();
  // Restored jobs now match a backup, so there's nothing new to upload.
  try { sessionStorage.setItem('surveybuddy.restored', `${n} job${n === 1 ? '' : 's'}${saved ? ` and ${saved} photo${saved === 1 ? '' : 's'}` : ''} restored`); } catch { /* fine */ }
  location.hash = 'jobs';
  location.reload();
}

async function restoreFile(file) {
  lastError = '';
  try {
    setBusy('Reading backup file…');
    const { jobs, photos } = readBundle(await file.text());
    await finishRestore(jobs, photos);
  } catch (e) {
    busy = '';
    lastError = e.message || 'That file could not be read.';
    refresh();
  }
}

async function saveFile() {
  lastError = '';
  try {
    setBusy('Packing jobs and photos…');
    const { text, photos, missing } = await makeBundle(ctx.data.jobs, photoStore.getPhoto, (i, n) => { busy = `Packing photo ${i} of ${n}…`; refresh(); });
    busy = '';
    refresh();
    ctx.offerFile(`survey-sam-backup-${new Date().toLocaleDateString('en-CA')}.json`, text, 'application/json');
    if (missing) ctx.toast(`${missing} photo${missing === 1 ? ' was' : 's were'} not on this device, so ${missing === 1 ? 'it is' : 'they are'} not in the file`);
    else if (photos) ctx.toast(`Saved with ${photos} photo${photos === 1 ? '' : 's'}`);
  } catch (e) {
    busy = '';
    lastError = e.message || 'The backup file could not be made.';
    refresh();
  }
}

// ---------- the panel ----------
const SETUP_STEPS = `
  <ol class="small" style="margin:0;padding-left:20px;display:grid;gap:4px">
    <li>On a computer, open <a href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noopener">Google Cloud Console</a> signed in to the Google account you want backups in, and make a project named <b>Survey Sam</b>.</li>
    <li>Open <a href="https://console.cloud.google.com/apis/library/drive.googleapis.com" target="_blank" rel="noopener">Google Drive API</a> and press <b>Enable</b>.</li>
    <li>Open <a href="https://console.cloud.google.com/auth/overview" target="_blank" rel="noopener">Google Auth Platform</a>, press <b>Get started</b>, name the app Survey Sam, pick your email, choose <b>External</b>, and finish.</li>
    <li>Under <b>Audience</b>, add your own Gmail address as a test user.</li>
    <li>Under <b>Clients</b>, press <b>Create client</b>, pick <b>Web application</b>, and under Authorized JavaScript origins add <code>${esc(ORIGIN || 'https://maverick18-ai.github.io')}</code>. Leave redirect URIs empty and press Create.</li>
    <li>Copy the <b>Client ID</b> (it ends in .apps.googleusercontent.com) and paste it below.</li>
  </ol>`;

function snapList() {
  if (!snaps) return '';
  if (!snaps.length) return '<p class="small muted" style="margin:0">No backups in Drive yet.</p>';
  return `<div class="stack" style="gap:6px">${snaps.slice(0, 15).map((s) => `
    <div class="row between" style="gap:8px;border-top:1px solid var(--line);padding-top:6px">
      <span class="small"><b>${esc(new Date(`${s.date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }))}</b><br><span class="muted">${esc(s.device)}${s.device === cfg.device ? ' (this device)' : ''} · saved ${esc(ago(s.modifiedTime))}</span></span>
      ${confirmId === s.id
        ? `<span class="row" style="gap:6px"><button class="primary" data-bk="restore-yes" data-id="${esc(s.id)}">Yes, restore</button><button data-bk="restore-no">Cancel</button></span>`
        : `<button data-bk="restore-ask" data-id="${esc(s.id)}">Restore</button>`}
    </div>`).join('')}
    ${confirmId ? '<p class="hint" style="margin:0">Restoring adds the jobs and photos from that backup. A job that is on this device and in the backup is replaced by the backup copy. Other jobs here are kept.</p>' : ''}
  </div>`;
}

function driveHTML() {
  if (!clientId() || cfg.editingId) {
    return `
    <p class="small muted" style="margin:0">Google Drive backup saves your jobs and photos to your own Drive, so a lost or broken phone doesn't mean lost work. Google needs a one-time setup (about 10 minutes on a computer) to let this app save to your Drive.</p>
    <details ${cfg.editingId ? 'open' : ''}><summary class="small" style="cursor:pointer;font-weight:600">How to set it up</summary>${SETUP_STEPS}</details>
    <label>Google client ID<input id="bk-client" value="${esc(cfg.clientId || '')}" autocomplete="off" spellcheck="false"></label>
    <div class="row"><button class="primary" data-bk="save-client">Save client ID</button>${cfg.editingId ? '<button data-bk="cancel-client">Cancel</button>' : ''}</div>`;
  }
  const on = tokenValid();
  const last = cfg.lastBackup ? `Last Drive backup ${ago(cfg.lastBackup)}${dirty() ? ', with changes since then' : ''}.` : 'Not backed up to Drive yet.';
  return `
    <p class="small" style="margin:0">${esc(last)} <span class="muted">This device saves as "${esc(cfg.device)}".</span></p>
    <div class="row">
      <button class="primary" data-bk="backup">${on ? 'Back up now' : 'Connect and back up'}</button>
      <button data-bk="list">Restore from Drive</button>
      ${on ? '<button class="ghost" data-bk="disconnect">Disconnect</button>' : ''}
    </div>
    <label class="bk-check"><input type="checkbox" id="bk-auto" ${cfg.auto ? 'checked' : ''}><span>Back up automatically after changes while connected</span></label>
    <p class="hint" style="margin:0">Google signs you out of the app after about an hour. When that happens, tap the cloud button at the top to sign in again and back up. Backups go in the "Survey Buddy backup" folder in your Drive, one copy per device per day. The app can only see files it made. <a href="privacy.html">Privacy policy</a></p>
    ${snapList()}
    ${GOOGLE_CLIENT_ID ? '' : '<p class="small" style="margin:0"><button class="ghost" data-bk="edit-client" style="padding:0;min-height:0;border:0;text-decoration:underline">Change Google client ID</button></p>'}`;
}

function panelHTML() {
  return `
  <div class="panel stack">
    <h3>Back up and restore</h3>
    ${busy ? `<div class="notice" role="status">${esc(busy)}</div>` : ''}
    ${lastError ? `<div class="notice err" role="alert">${esc(lastError)}</div>` : ''}
    <div class="stack" style="gap:10px">
      <h4 style="margin:0">Google Drive</h4>
      ${driveHTML()}
    </div>
    <div class="stack" style="gap:10px;border-top:1px solid var(--line);padding-top:12px">
      <h4 style="margin:0">Backup file</h4>
      <p class="small muted" style="margin:0">Save every job and photo in one file, to keep a copy or move to another phone or computer.</p>
      <div class="row">
        <button data-bk="file">Save backup file</button>
        <label class="btn" style="flex-direction:row;color:var(--ink);font-size:1rem">Restore from a backup file<input id="bk-file" type="file" accept=".json,application/json" hidden></label>
      </div>
    </div>
  </div>`;
}

/** Fill `el` with the panel. Called by the Jobs screen each time it draws. */
export function mountBackupPanel(el) {
  el.id = 'backup-panel';
  el.innerHTML = panelHTML();
  if (el.dataset.wired) return;
  el.dataset.wired = '1';
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-bk]');
    if (!b || busy) return;
    const act = b.dataset.bk;
    if (act === 'backup') backupNow();
    if (act === 'list') { confirmId = ''; listSnaps(); }
    if (act === 'restore-ask') { confirmId = b.dataset.id; refresh(); }
    if (act === 'restore-no') { confirmId = ''; refresh(); }
    if (act === 'restore-yes') { const id = confirmId; confirmId = ''; restoreFrom(id); }
    if (act === 'disconnect') { disconnect(); snaps = null; refresh(); ctx.toast('Disconnected from Google Drive'); }
    if (act === 'file') saveFile();
    if (act === 'edit-client') { cfg.editingId = true; refresh(); }
    if (act === 'cancel-client') { cfg.editingId = false; refresh(); }
    if (act === 'save-client') {
      const v = (document.getElementById('bk-client')?.value || '').trim();
      if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(v)) { lastError = 'That does not look like a client ID. It ends in .apps.googleusercontent.com.'; refresh(); return; }
      if (v !== cfg.clientId) disconnect();
      Object.assign(cfg, { clientId: v, editingId: false });
      lastError = '';
      saveCfg(); refresh();
      ctx.toast('Saved. Tap Connect and back up.');
    }
  });
  el.addEventListener('change', (e) => {
    if (e.target.id === 'bk-auto') { cfg.auto = e.target.checked; saveCfg(); }
    if (e.target.id === 'bk-file' && e.target.files?.[0]) restoreFile(e.target.files[0]);
  });
}

// ---------- header cloud button ----------
const CLOUD = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M7 18h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.4 9.2 4.5 4.5 0 0 0 7 18Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';

function paintStatus() {
  const b = document.getElementById('cloud-btn');
  if (!b) return;
  const stale = !cfg.lastBackup || (dirty() && Date.now() - new Date(cfg.lastBackup).getTime() > 3600000);
  b.classList.toggle('due', stale);
  const label = busy ? 'Backing up…' : lastError ? 'Backup failed' : !cfg.lastBackup ? 'Back up' : dirty() ? 'Back up' : `Saved ${ago(cfg.lastBackup)}`;
  b.innerHTML = `${CLOUD}<span>${esc(label)}</span>`;
  b.title = !clientId() ? 'Set up backup to Google Drive' : cfg.lastBackup ? `Last Google Drive backup ${ago(cfg.lastBackup)}. Tap to back up now.` : 'Tap to back up to Google Drive';
}

/**
 * Start backup features. `context` gives the app's data and helpers:
 * { data, save, toast, offerFile }.
 */
export function initBackup(context) {
  ctx = context;
  const css = document.createElement('style');
  css.textContent = `#cloud-btn{display:inline-flex;align-items:center;gap:6px;min-height:36px;padding:4px 10px;border-radius:999px;font-size:.85rem;font-weight:600;background:transparent;color:var(--band-ink);border:1px solid color-mix(in srgb,var(--band-ink) 35%,transparent)}
  #cloud-btn.due{background:var(--accent);border-color:var(--accent);color:var(--accent-ink)}
  .bk-check{flex-direction:row;align-items:center;gap:10px;font-size:.95rem;font-weight:500;color:var(--ink)}
  .bk-check input{width:22px;height:22px;min-height:0;padding:0;flex:none;margin:0;accent-color:var(--accent)}
  @media (max-width:420px){#cloud-btn span{display:none}#cloud-btn{padding:6px 9px}}`;
  document.head.appendChild(css);
  const bar = document.querySelector('header.top .wrap');
  if (bar && !document.getElementById('cloud-btn')) {
    const b = Object.assign(document.createElement('button'), { id: 'cloud-btn', type: 'button' });
    b.setAttribute('aria-label', 'Back up to Google Drive');
    b.addEventListener('click', () => {
      if (clientId()) { backupNow(); return; }
      // Not set up yet: take them to the setup steps
      if (location.hash !== '#jobs') location.hash = 'jobs';
      setTimeout(() => document.getElementById('backup-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
    });
    bar.appendChild(b);
  }
  if (cfg.sig == null && cfg.lastBackup == null) cfg.sig = ''; // first run: nothing backed up
  paintStatus();
  setInterval(paintStatus, 60000);

  store.onSave((data) => {
    paintStatus();
    if (!cfg.auto || !tokenValid() || !clientId()) return;
    clearTimeout(autoTimer);
    autoTimer = setTimeout(() => { if (cfg.sig !== jobsSig(data)) backupNow({ quiet: true }); }, AUTO_DELAY);
  });

  let note = '';
  try { note = sessionStorage.getItem('surveybuddy.restored') || ''; sessionStorage.removeItem('surveybuddy.restored'); } catch { /* fine */ }
  if (note) setTimeout(() => ctx.toast(note), 300);
}
