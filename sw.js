// Survey Sam service worker: makes the app open with no signal.
//
// Updates: every request for the app's own files goes to the network first
// (with `cache: 'no-cache'`, so the browser revalidates instead of reusing its
// ~10 minute GitHub Pages copy), and the cache is only a fallback. With signal
// you always get the newest version; without signal you get the last one that
// loaded. There is no "stuck on an old copy" state to escape from.
//
// When you add a file under js/, css/ or img/, add it to ASSETS below.
// tests/offline.test.mjs fails if one is missing or listed but not on disk.
// A file left off the list still gets cached the first time it loads online,
// but listing it means a fresh install works offline straight away.

const CACHE = 'survey-buddy-v1';
const FONTS = 'survey-buddy-fonts-v1';

const ASSETS = [
  './',
  'index.html',
  'privacy.html',
  'manifest.webmanifest',
  'favicon.ico',
  'img/apple-touch-icon.png',
  'img/banner.webp',
  'img/icon-192.png',
  'img/icon-512.png',
  'img/icon-96.png',
  'img/icon-maskable-512.png',
  'img/logo-480.png',
  'img/logo-960.png',
  'img/tool-cogo.webp',
  'img/tool-curves.webp',
  'img/tool-grade.webp',
  'img/tool-level.webp',
  'img/tool-notes.webp',
  'img/tool-photos.webp',
  'img/tool-pipes.webp',
  'img/tool-points.webp',
  'img/tool-sewer.webp',
  'img/tool-ties.webp',
  'img/tool-trav.webp',
  'css/app.css',
  'css/motion.css',
  'css/contours.svg',
  'js/ai.js',
  'js/angles.js',
  'js/app.js',
  'js/backup-view.js',
  'js/bundle.js',
  'js/cloud-config.js',
  'js/cogo.js',
  'js/collector.js',
  'js/curves-view.js',
  'js/curves.js',
  'js/files-view.js',
  'js/files.js',
  'js/jobs.js',
  'js/gdrive.js',
  'js/geo.js',
  'js/weather.js',
  'js/weather-view.js',
  'js/exif.js',
  'js/photo-log.js',
  'js/grade-view.js',
  'js/grade.js',
  'js/import-view.js',
  'js/inbox.js',
  'js/kmz.js',
  'js/kmz-view.js',
  'js/layout.js',
  'js/layout-view.js',
  'js/level.js',
  'js/live-sheet.js',
  'js/lsq.js',
  'js/monuments.js',
  'js/motion.js',
  'js/monuments-view.js',
  'js/notes.js',
  'js/num.js',
  'js/offline.js',
  'js/offset-ai.js',
  'js/offset-view.js',
  'js/offset.js',
  'js/pdf.js',
  'js/photos.js',
  'js/points.js',
  'js/pipes-view.js',
  'js/pipes.js',
  'js/reports.js',
  'js/settings-view.js',
  'js/sewer.js',
  'js/sheet.js',
  'js/spcs.js',
  'js/stadia.js',
  'js/store.js',
  'js/tile-order.js',
  'js/traverse.js',
];

// How long to wait on a weak signal before showing the saved copy.
const NETWORK_TIMEOUT_MS = 4000;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // One by one rather than cache.addAll, so a single missing file can't
    // block the whole install.
    await Promise.allSettled(ASSETS.map(async (path) => {
      const res = await fetch(new Request(path, { cache: 'no-cache' }));
      if (res.ok) await cache.put(path, res);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = new Set([CACHE, FONTS, 'survey-buddy-share']);
    for (const key of await caches.keys()) {
      if (key.startsWith('survey-buddy') && !keep.has(key)) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method === 'POST' && url.origin === self.location.origin && url.searchParams.has('share-target')) {
    event.respondWith(receiveShare(req));
    return;
  }
  if (req.method !== 'GET') return;

  if (url.origin === self.location.origin) {
    event.respondWith(networkFirst(req, url).then((res) => { remember(event, url, res); return res; }));
  } else if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(fonts(req));
  }
});

// Which deploy each open page actually got, so js/offline.js can tell when a slow
// connection left it running the saved copy and offer the new one.
const served = new Map(); // client id -> { page, app }: the Last-Modified of each
function remember(event, url, res) {
  const what = event.request.mode === 'navigate' ? 'page' : url.pathname.endsWith('/js/app.js') && event.request.method === 'GET' ? 'app' : '';
  const id = event.resultingClientId || event.clientId;
  if (!what || !id) return;
  if (served.size > 20) served.delete(served.keys().next().value);
  served.set(id, { ...served.get(id), [what]: res.headers.get('last-modified') });
}
self.addEventListener('message', (event) => {
  if (event.data === 'served') event.ports[0]?.postMessage(served.get(event.source?.id) || null);
});

async function networkFirst(req, url) {
  const cache = await caches.open(CACHE);
  // The app's page shares one cache entry ('./'), whatever the hash or query.
  // Other pages (privacy.html) keep their own entry, so opening one never
  // replaces the saved app.
  const navigate = req.mode === 'navigate';
  const isPage = url.pathname === scopePath() || url.pathname === `${scopePath()}index.html`;
  const pageUrl = url.origin + url.pathname;
  const key = isPage ? './' : navigate ? pageUrl : req;
  const fresh = fetch(isPage || navigate
    ? new Request(pageUrl, { cache: 'no-cache', credentials: 'same-origin' })
    : new Request(req, { cache: 'no-cache' }))
    .then((res) => {
      if (res.ok && res.type === 'basic') cache.put(key, res.clone());
      return res;
    });
  const saved = () => cache.match(key, { ignoreSearch: true })
    .then((hit) => hit || (isPage ? cache.match('index.html') : undefined));

  try {
    return await withTimeout(fresh, NETWORK_TIMEOUT_MS);
  } catch (err) {
    // No signal, or a weak one: show the saved copy if there is one. A slow
    // download keeps going and refreshes the cache when it lands.
    const hit = await saved();
    if (hit) {
      fresh.catch(() => {});
      return hit;
    }
    return fresh;
  }
}

// Font files have versioned URLs, so a saved copy is always right. The
// stylesheet is refreshed in the background.
async function fonts(req) {
  const cache = await caches.open(FONTS);
  const hit = await cache.match(req);
  const update = fetch(req).then((res) => {
    if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
    return res;
  });
  if (hit) {
    update.catch(() => {});
    return hit;
  }
  return update;
}

// Android "Share to Survey Sam" (share_target in manifest.webmanifest). The
// shared file is parked in a cache and the Import screen picks it up
// (js/inbox.js takeSharedFile). Keep SHARE_CACHE, the key and the headers in
// step with js/inbox.js; tests/share.test.mjs checks they match.
const SHARE_CACHE = 'survey-buddy-share';
const SHARE_KEY = 'shared-file';
const IMPORT_EXTS = ['csv', 'txt', 'rw5', 'jxl', 'xml', 'gsi', 'asc', 'pnt'];

async function receiveShare(req) {
  try {
    const form = await req.formData();
    const files = form.getAll('file').filter((f) => f && typeof f !== 'string' && f.size > 0);
    const file = files.find((f) => IMPORT_EXTS.includes(String(f.name || '').split('.').pop().toLowerCase())) || files[0];
    const text = String(form.get('text') || '');
    let res = null;
    if (file) res = new Response(file, { headers: { 'x-file-name': encodeURIComponent(file.name || 'Shared file'), 'x-file-count': String(files.length) } });
    else if (text.trim()) res = new Response(text, { headers: { 'x-file-name': '', 'x-file-count': '1' } });
    if (res) await (await caches.open(SHARE_CACHE)).put(SHARE_KEY, res);
  } catch (err) {
    // Fall through: the Import screen opens and the person can pick the file by hand
  }
  return Response.redirect(new URL('./#import', self.registration.scope).href, 303);
}

function scopePath() {
  return new URL(self.registration.scope).pathname;
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('network timeout')), ms);
    promise.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}
