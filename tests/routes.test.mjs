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
