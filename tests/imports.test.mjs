// Guards against merge leftovers like the one that broke the live site on
// 2026-12-10: js/app.js used pipesIcon/renderPipes after a merge dropped the
// import line, so the app threw on load and stuck at "Loading…".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const dir = new URL('../js/', import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith('.js'));
const src = Object.fromEntries(files.map((f) => [f, readFileSync(new URL(f, dir), 'utf8')]));

const exportsOf = (code) => new Set([...code.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z_$][\w$]*)/g)].map((m) => m[1]));
const declared = (code) => new Set([
  ...[...code.matchAll(/(?:function\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/g)].map((m) => m[1]),
  ...[...code.matchAll(/import\s*\{([^}]*)\}/g)].flatMap((m) => m[1].split(',').map((s) => s.trim().split(/\s+as\s+/).pop()).filter(Boolean)),
  ...[...code.matchAll(/import\s+\*\s+as\s+([\w$]+)/g)].map((m) => m[1]),
  // Destructured parameters and bindings: function f({ a, b = 1 }) / const { a } = x
  ...[...code.matchAll(/\{([^{}()]*)\}\s*[)=]/g)].flatMap((m) => m[1].split(',').map((s) => s.split('=')[0].split(':').pop().trim())).filter(Boolean),
]);

test('every module uses only names it imports or declares from sibling modules', () => {
  for (const [f, code] of Object.entries(src)) {
    const mine = declared(code);
    const stripped = code.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [g, other] of Object.entries(src)) {
      if (g === f) continue;
      for (const name of exportsOf(other)) {
        if (mine.has(name)) continue;
        // Count only code-shaped uses (a call, an argument, an interpolation) so
        // the same word in UI prose doesn't trip the check.
        const n = name.replace(/\$/g, '\\$');
        const used = new RegExp(`(?<![\\w$.])${n}\\s*\\(|[(,]\\s*${n}\\s*[,)]|\\$\\{\\s*${n}\\b`).test(stripped);
        assert.ok(!used, `${f} uses ${name} (exported by ${g}) without importing it`);
      }
    }
  }
});

test('every relative import points at a file that exists', () => {
  for (const [f, code] of Object.entries(src)) {
    for (const m of code.matchAll(/from\s+'\.\/([^']+)'/g)) assert.ok(files.includes(m[1]), `${f} imports missing ./${m[1]}`);
  }
});
