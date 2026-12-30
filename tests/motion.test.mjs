// Motion must never get in the way: it follows the direction of travel, and it
// switches off when the device asks for reduced motion.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { slideDirection } from '../js/motion.js';

test('screens slide forward into a tool and back out to home', () => {
  assert.equal(slideDirection('job', 'cogo'), 'forward');
  assert.equal(slideDirection('cogo', 'job'), 'back');
  assert.equal(slideDirection('files', 'import'), 'forward');
  assert.equal(slideDirection('jobedit', 'jobs'), 'back');
  assert.equal(slideDirection('points', 'grade'), 'forward');
});

test('every animation in motion.css sits inside the reduced-motion guard', () => {
  const css = readFileSync(new URL('../css/motion.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').trim();
  const open = '@media (prefers-reduced-motion: no-preference) {';
  assert.ok(css.startsWith(open));
  let depth = 0, end = 0;
  for (let i = 0; i < css.length; i++) {
    if (css[i] === '{') depth++;
    if (css[i] === '}' && --depth === 0) { end = i; break; }
  }
  assert.match(css.slice(end + 1).trim(), /^@media print \{[^}]*animation: none !important; \} \}$/);
});
