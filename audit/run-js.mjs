// Runs the app's own math on a batch of cases and prints the results as JSON.
// Used by audit/verify.py, which checks every answer against an independent
// 50-digit implementation. Usage: node audit/run-js.mjs < cases.json
import * as angles from '../js/angles.js';
import * as cogo from '../js/cogo.js';
import * as traverse from '../js/traverse.js';
import * as level from '../js/level.js';
import * as sewer from '../js/sewer.js';
import * as notes from '../js/notes.js';
import * as num from '../js/num.js';
import * as lsq from '../js/lsq.js';
import * as stadia from '../js/stadia.js';
import * as curves from '../js/curves.js';
import * as grade from '../js/grade.js';
import * as offset from '../js/offset.js';

const mods = { angles, cogo, traverse, lsq, level, sewer, notes, num, stadia, curves, grade, offset };
const chunks = [];
for await (const c of process.stdin) chunks.push(c);
const cases = JSON.parse(Buffer.concat(chunks).toString());
const fix = (v) => {
  if (typeof v === 'number' && !Number.isFinite(v)) return { nonfinite: String(v) };
  if (Array.isArray(v)) return v.map(fix);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fix(x)]));
  return v;
};
const out = cases.map(({ fn, args }) => {
  const [m, f] = fn.split('.');
  try { return { ok: fix(mods[m][f](...args)) }; } catch (e) { return { error: e.message }; }
});
process.stdout.write(JSON.stringify(out));
