// Security guards for sharing the app (December 2026 review).
// 1. index.html carries a content security policy that blocks injected script.
// 2. Text from jobs, backups and imported files is escaped before it goes into HTML.
// 3. Photos restored from a backup file can only ever be images.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readBundle, safeImageType } from '../js/bundle.js';

const root = new URL('../', import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), 'utf8');
const html = read('index.html');

const cspOf = (doc) => {
  const m = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(doc);
  assert.ok(m, 'index.html has a Content-Security-Policy meta tag');
  return Object.fromEntries(m[1].split(';').map((d) => d.trim()).filter(Boolean).map((d) => { const [k, ...v] = d.split(/\s+/); return [k, v]; }));
};

test('CSP blocks inline and injected script', () => {
  const csp = cspOf(html);
  assert.deepEqual(csp['default-src'], ["'self'"]);
  assert.deepEqual(csp['object-src'], ["'none'"]);
  assert.deepEqual(csp['base-uri'], ["'self'"]);
  const script = csp['script-src'];
  assert.ok(script.includes("'self'"));
  for (const bad of ["'unsafe-inline'", "'unsafe-eval'", 'data:', 'blob:', '*', 'https:']) assert.ok(!script.includes(bad), `script-src must not allow ${bad}`);
  // Only https hosts, and only Google's
  for (const s of script.filter((x) => x !== "'self'")) assert.match(s, /^https:\/\/[a-z.]+\.(google|gstatic)\.com$/, s);
});

test('CSP still allows what the app uses', () => {
  const csp = cspOf(html);
  // Google sign-in (Drive backup) and the Drive file picker load these scripts
  for (const h of ['https://accounts.google.com', 'https://apis.google.com']) assert.ok(csp['script-src'].includes(h), h);
  for (const h of ['https://accounts.google.com', 'https://docs.google.com']) assert.ok(csp['frame-src'].includes(h), h);
  // Drive REST calls, and the weather screen
  for (const h of ['https://www.googleapis.com', 'https://api.open-meteo.com']) assert.ok(csp['connect-src'].includes(h), h);
  assert.ok(csp['font-src'].includes('https://fonts.gstatic.com'));
  assert.ok(csp['style-src'].includes('https://fonts.googleapis.com'));
  // Photo thumbnails are blob: URLs
  assert.ok(csp['img-src'].includes('blob:'));
  assert.ok(csp['worker-src'].includes("'self'"));
  // Every host the code names is allowed somewhere
  const allowed = Object.values(csp).flat().join(' ');
  for (const f of fs.readdirSync(new URL('js/', root)).filter((x) => x.endsWith('.js'))) {
    const src = read('js/' + f);
    for (const [, url] of src.matchAll(/(?:src:|fetch\w*\(|const (?:API|UPLOAD) =)\s*['`](https:\/\/[^/'`$]+)/g)) {
      assert.ok(allowed.includes(url), `${f} loads ${url}, which the CSP does not allow`);
    }
  }
  assert.ok(allowed.includes(new URL(read('js/weather.js').match(/`(https:\/\/[^/`]+)/)[1]).origin));
});

test('index.html has no inline script or inline event handlers', () => {
  for (const [, attrs] of html.matchAll(/<script\b([^>]*)>/g)) assert.match(attrs, /\bsrc="/, 'every <script> has a src');
  assert.doesNotMatch(html, /\son[a-z]+=/i);
});

test('screens never put an unescaped id or status into HTML', () => {
  // A backup file from someone else could hold an id like  x"><img src=x onerror=...>
  // Building HTML with  data-id="${x.id}"  would run it. Wrap these in esc().
  const files = fs.readdirSync(new URL('js/', root)).filter((f) => f === 'app.js' || f.endsWith('-view.js'));
  const bad = [];
  for (const f of files) {
    read('js/' + f).split('\n').forEach((line, i) => {
      for (const m of line.matchAll(/="[^"]*\$\{([A-Za-z_][\w.]*(?:\(\))?\.(?:id|status))\}/g)) bad.push(`${f}:${i + 1} ${m[1]}`);
      if (/innerHTML[^;]*\son[a-z]+=/.test(line)) bad.push(`${f}:${i + 1} inline handler`);
    });
  }
  assert.deepEqual(bad, []);
});

test('restored photos are always images', () => {
  assert.equal(safeImageType('image/png'), 'image/png');
  assert.equal(safeImageType('IMAGE/JPEG'), 'image/jpeg');
  for (const t of ['text/html', 'image/svg+xml', 'application/xhtml+xml', '', undefined, 'text/html;image/png']) assert.equal(safeImageType(t), 'image/jpeg', String(t));
  const page = Buffer.from('<script>alert(1)</script>').toString('base64');
  const { photos } = readBundle(JSON.stringify({ jobs: [], photoData: { p1: { type: 'text/html', full: page, thumb: page } } }));
  assert.equal(photos[0][1].blob.type, 'image/jpeg');
  assert.equal(photos[0][1].thumb.type, 'image/jpeg');
});
