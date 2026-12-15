// Getting files into the Import screen without a server:
//
//  - Android share: manifest.webmanifest lists Survey Sam as a share target.
//    sw.js catches the shared file, parks it in the cache below and opens
//    #import, which picks it up with takeSharedFile().
//  - Google Drive: the Google Picker lets the person choose any file in their
//    Drive. Picking it grants this app (drive.file scope) access to that one
//    file, so the app can then download it. Without the picker the app can't
//    see files it didn't make, even ones saved into its own folder.

export const SHARE_CACHE = 'survey-buddy-share';
export const SHARE_KEY = 'shared-file';

/** File types the Import screen reads. */
export const IMPORT_EXTS = ['csv', 'txt', 'rw5', 'jxl', 'xml', 'gsi', 'asc', 'pnt'];
export const isImportable = (name) => IMPORT_EXTS.includes(String(name || '').split('.').pop().toLowerCase());

/**
 * The file shared to the app, if one is waiting: { name, text, count }.
 * It's removed once read, so it's only imported once.
 */
export async function takeSharedFile(cacheStorage = globalThis.caches) {
  if (!cacheStorage) return null;
  const cache = await cacheStorage.open(SHARE_CACHE);
  const hit = await cache.match(SHARE_KEY);
  if (!hit) return null;
  await cache.delete(SHARE_KEY);
  // An empty name means shared text rather than a file (shown like pasted text)
  const raw = hit.headers.get('x-file-name');
  let name = '';
  try { name = raw ? decodeURIComponent(raw) : ''; } catch { name = 'Shared file'; }
  const count = Number(hit.headers.get('x-file-count')) || 1;
  return { name, text: await hit.text(), count };
}

/**
 * What sw.js stores for a share: the first importable file (else the first
 * file) from the form, with its name in a header. Returns null when nothing usable was sent.
 */
export function sharedResponse(files, text = '') {
  const list = (files || []).filter((f) => f && typeof f !== 'string' && f.size > 0);
  const file = list.find((f) => isImportable(f.name)) || list[0];
  if (file) {
    return new Response(file, { headers: { 'x-file-name': encodeURIComponent(file.name || 'Shared file'), 'x-file-count': String(list.length) } });
  }
  // Some apps share points as plain text instead of a file
  if (String(text).trim()) return new Response(String(text), { headers: { 'x-file-name': '', 'x-file-count': '1' } });
  return null;
}

/** The Cloud project number, which the picker needs as its app ID, from the OAuth client ID. */
export const projectNumber = (clientId) => (/^(\d+)-/.exec(String(clientId || '').trim()) || [])[1] || '';

// ---------- Google Picker (browser only) ----------
let gapiPromise = null;
function loadPicker() {
  if (window.google?.picker) return Promise.resolve();
  if (gapiPromise) return gapiPromise;
  gapiPromise = new Promise((resolve, reject) => {
    const fail = () => { gapiPromise = null; reject(new Error('Could not reach Google. Check your signal and try again.')); };
    const s = Object.assign(document.createElement('script'), { src: 'https://apis.google.com/js/api.js', async: true });
    s.onload = () => window.gapi.load('picker', { callback: resolve, onerror: fail });
    s.onerror = fail;
    document.head.appendChild(s);
  });
  return gapiPromise;
}

/**
 * Show Google's file picker. Resolves to { id, name, mimeType } or null if cancelled.
 * The first tab is the Survey Sam inbox folder; the second searches all of Drive.
 */
export async function pickDriveFile({ token, apiKey, clientId, inboxId }) {
  await loadPicker();
  const P = window.google.picker;
  return new Promise((resolve) => {
    const inbox = new P.DocsView(P.ViewId.DOCS).setIncludeFolders(true).setMode(P.DocsViewMode.LIST);
    if (inboxId) inbox.setParent(inboxId);
    const all = new P.DocsView(P.ViewId.DOCS).setIncludeFolders(true).setMode(P.DocsViewMode.LIST);
    if (inbox.setLabel) { inbox.setLabel('Survey Sam inbox'); all.setLabel('All of Drive'); }
    const b = new P.PickerBuilder()
      .setOAuthToken(token)
      .setAppId(projectNumber(clientId))
      .setOrigin(location.origin)
      .setTitle('Pick a file to import')
      .addView(inbox)
      .addView(all)
      .setCallback((d) => {
        const a = d[P.Response.ACTION];
        if (a === P.Action.PICKED) {
          const doc = d[P.Response.DOCUMENTS][0];
          resolve({ id: doc[P.Document.ID], name: doc[P.Document.NAME], mimeType: doc[P.Document.MIME_TYPE] || '' });
        } else if (a === P.Action.CANCEL) resolve(null);
      });
    if (apiKey) b.setDeveloperKey(apiKey);
    b.build().setVisible(true);
  });
}
