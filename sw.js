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
  'manifest.webmanifest',
  'favicon.ico',
  'img/apple-touch-icon.png',
  'img/banner-1440.jpg',
  'img/banner-720.jpg',
  'img/icon-192.png',
  'img/icon-512.png',
  'img/icon-96.png',
  'img/icon-maskable-512.png',
  'img/logo-480.png',
  'img/logo-960.png',
  'css/app.css',
  'css/contours.svg',
  'js/angles.js',
  'js/app.js',
  'js/backup-view.js',
  'js/bundle.js',
  'js/cloud-config.js',
  'js/cogo.js',
  'js/collector.js',
  'js/curves-view.js',
  'js/curves.js',
  'js/gdrive.js',
  'js/geo.js',
  'js/grade-view.js',
  'js/grade.js',
  'js/import-view.js',
  'js/level.js',
  'js/lsq.js',
  'js/notes.js',
  'js/num.js',
  'js/offline.js',
  'js/pdf.js',
  'js/photos.js',
  'js/pipes-view.js',
  'js/pipes.js',
  'js/reports.js',
  'js/sewer.js',
  'js/sheet.js',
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
    const keep = new Set([CACHE, FONTS]);
    for (const key of await caches.keys()) {
      if (key.startsWith('survey-buddy') && !keep.has(key)) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin === self.location.origin) {
    event.respondWith(networkFirst(req, url));
  } else if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(fonts(req));
  }
});

async function networkFirst(req, url) {
  const cache = await caches.open(CACHE);
  // Pages share one cache entry ('./'), whatever the hash or query.
  const isPage = req.mode === 'navigate' || url.pathname === scopePath();
  const key = isPage ? './' : req;
  const fresh = fetch(isPage
    ? new Request(url.origin + url.pathname, { cache: 'no-cache', credentials: 'same-origin' })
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

function scopePath() {
  return new URL(self.registration.scope).pathname;
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('network timeout')), ms);
    promise.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}
