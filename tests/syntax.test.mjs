// Every browser module must at least parse. On 2026-12-11 a merge left two
// `function viewGrade` declarations in js/app.js: a SyntaxError that stopped the
// whole app loading, which none of the other tests import app.js to see.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../js/', import.meta.url));
const root = fileURLToPath(new URL('../', import.meta.url));

test('every file in js/ and sw.js parses', () => {
  const files = [...readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => dir + f), root + 'sw.js'];
  for (const f of files) {
    const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
    assert.equal(r.status, 0, `${f} does not parse:\n${r.stderr}`);
  }
});

test('no function is declared twice at the top level of a module', () => {
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.js'))) {
    const src = spawnSync('cat', [dir + f], { encoding: 'utf8' }).stdout;
    const names = [...src.matchAll(/^(?:export\s+)?(?:async\s+)?function\*?\s+([\w$]+)/gm)].map((m) => m[1]);
    const dup = names.filter((n, i) => names.indexOf(n) !== i);
    assert.deepEqual(dup, [], `${f} declares ${dup.join(', ')} more than once`);
  }
});
