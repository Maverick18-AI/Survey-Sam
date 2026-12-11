// Offline support: registers sw.js, shows an "Offline" tag in the header when
// there's no signal, and offers a reload when a newer version is deployed
// while the app is open (an installed app on a phone can stay open for days).
// Loaded by index.html only, so the preview artifact never registers a worker.

const CHECK_EVERY_MS = 5 * 60 * 1000;
const WATCH = ['./', 'js/app.js'];

injectStyles();
const top = document.querySelector('.top .wrap');
const offlineTag = el('span', 'sb-offline', 'Offline');
offlineTag.title = 'No signal. Using the copy saved on this device. Your work still saves here.';
top?.append(offlineTag);
const showNetwork = () => { offlineTag.hidden = navigator.onLine; };
addEventListener('online', showNetwork);
addEventListener('offline', showNetwork);
showNetwork();

if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  navigator.serviceWorker.register('sw.js').then((reg) => {
    let baseline = null;
    let lastCheck = 0;
    signature().then((s) => { baseline = s; });

    const check = async () => {
      if (document.hidden || !navigator.onLine || Date.now() - lastCheck < CHECK_EVERY_MS) return;
      lastCheck = Date.now();
      reg.update().catch(() => {});
      const now = await signature();
      if (baseline && now && now !== baseline) showUpdate();
    };
    document.addEventListener('visibilitychange', check);
    addEventListener('online', check);
    setInterval(check, CHECK_EVERY_MS);
  }).catch(() => {});
}

// A fingerprint of the deployed copy. HEAD requests skip the service worker's
// cache, so this always asks the server.
async function signature() {
  try {
    const parts = await Promise.all(WATCH.map(async (path) => {
      const res = await fetch(path, { method: 'HEAD', cache: 'no-store' });
      if (!res.ok) throw new Error(res.status);
      return `${res.headers.get('etag') || ''}|${res.headers.get('last-modified') || ''}|${res.headers.get('content-length') || ''}`;
    }));
    return parts.join(';');
  } catch {
    return null;
  }
}

function showUpdate() {
  if (document.querySelector('.sb-update')) return;
  const bar = el('div', 'sb-update');
  bar.setAttribute('role', 'status');
  bar.append(el('span', '', 'A new version of Survey Buddy is ready.'));
  const btn = el('button', 'primary', 'Reload');
  btn.type = 'button';
  btn.addEventListener('click', () => location.reload());
  const later = el('button', '', 'Later');
  later.type = 'button';
  later.addEventListener('click', () => bar.remove());
  const actions = el('div', 'sb-update-actions');
  actions.append(later, btn);
  bar.append(actions);
  document.body.append(bar);
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  return n;
}

function injectStyles() {
  const css = `
.sb-offline { flex: none; padding: 3px 9px; border-radius: 999px; border: 1px solid var(--band-accent);
  color: var(--band-accent); font-size: .8rem; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; }
.sb-offline[hidden] { display: none; }
.sb-update { position: fixed; z-index: 50; left: 50%; transform: translateX(-50%);
  bottom: calc(16px + env(safe-area-inset-bottom, 0px)); width: min(560px, calc(100% - 24px));
  display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 10px 12px 10px 16px;
  background: var(--band); color: var(--band-ink); border-left: 4px solid var(--accent);
  border-radius: 10px; box-shadow: 0 8px 24px rgba(0,0,0,.25); }
.sb-update span { flex: 1 1 220px; }
.sb-update-actions { display: flex; gap: 8px; margin-left: auto; }
`;
  const style = document.createElement('style');
  style.textContent = css;
  document.head.append(style);
}
