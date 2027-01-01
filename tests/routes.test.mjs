// Guards against merges that drop a screen's route: on 2026-12-11 a merge of
// main into another branch dropped 'import' from VIEWS and the view map in
// js/app.js, so the Points > Import a file button fell back to the home page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
const views = JSON.parse(app.match(/const VIEWS = (\[[^\]]*\])/)[1].replace(/'/g, '"'));
const map = app.match(/\(\{\s*(jobs: viewJobs[^}]*)\}\)\[v\]\(\)/)[1];

test('every screen a button or link opens has a route and a view', () => {
  const targets = new Set([
    ...[...app.matchAll(/data-view="([a-z]+)"/g)].map((m) => m[1]),
    ...[...app.matchAll(/tool\('nav', '([a-z]+)'/g)].map((m) => m[1]),
    ...[...app.matchAll(/href="#([a-z]+)"/g)].map((m) => m[1]),
    ...[...app.matchAll(/go\('([a-z]+)'\)/g)].map((m) => m[1]),
  ]);
  for (const v of targets) assert.ok(views.includes(v), `#${v} is opened but missing from VIEWS`);
});

test('every route in VIEWS has a view function that exists', () => {
  for (const v of views) {
    const m = map.match(new RegExp(`(?:^|[\\s,])${v}: (view\\w+)`));
    assert.ok(m, `VIEWS has ${v} but the view map in render() doesn't`);
    assert.match(app, new RegExp(`function ${m[1]}\\(`), `${m[1]} is not defined`);
  }
});

// Guards against merges that drop a home tile: on 2026-12-15 a hand merge of
// main (3D tile pictures, PR 39) into the Files branch (PR 40) kept main's
// tools list and silently dropped the Files tile. Every tool screen keeps a tile.
test('every tool screen has a home tile, and none is listed twice', () => {
  const tiles = [...app.matchAll(/tool\('(?:nav|new-[a-z]+)', '([a-z]*)'/g)].map((m) => m[1]).filter(Boolean);
  const expected = ['cogo', 'offset', 'curves', 'points', 'files', 'notes', 'ties', 'photos', 'grade', 'pipes', 'weather', 'monuments', 'layout'];
  for (const v of expected) assert.ok(tiles.includes(v), `home has no tile for ${v}`);
  for (const a of ['new-trav', 'new-lev', 'new-sew']) assert.ok(app.includes(`tool('${a}'`), `home has no ${a} tile`);
  assert.equal(new Set(tiles).size, tiles.length, `a home tile is listed twice: ${tiles.join(', ')}`);
});

// Points holds the job's own points; imported files sit under Reference as File Explorer.
test('File Explorer is a Reference tile, not one of the main tools', () => {
  const tools = app.match(/const tools = \[([\s\S]*?)\n  \];/)[1];
  const refs = app.match(/const refs = \[([\s\S]*?)\n  \];/)[1];
  assert.ok(!/tool\('nav', 'files'/.test(tools), 'Files is still in the main tools');
  assert.match(refs, /tool\('nav', 'files', [^,]+, 'File Explorer'/);
  assert.match(refs, /tool\('nav', 'pipes'/);
  assert.match(refs, /tool\('nav', 'weather'/);
});
