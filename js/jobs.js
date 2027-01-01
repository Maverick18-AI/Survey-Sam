// Jobs: starting one, the summary line on each job card, and the order the Jobs list shows them in.
// Kept free of the page so it can be tested in Node.
import { newJob } from './store.js';

/** The kinds of work a job holds, in the order the summary line names them. */
const PARTS = [
  ['traverses', 'traverse', 'traverses'],
  ['levels', 'level run', 'level runs'],
  ['sewers', 'sewer sheet', 'sewer sheets'],
  ['points', 'point', 'points'],
  ['layouts', 'layout day', 'layout days'],
  ['topos', 'topo day', 'topo days'],
  ['notes', 'note', 'notes'],
  ['ties', 'control point', 'control points'],
  ['monuments', 'monument', 'monuments'],
  ['photos', 'photo', 'photos'],
  ['grades', 'grade sheet', 'grade sheets'],
  ['files', 'file', 'files'],
];

/** Everything movable out of the no-job workspace into a new job (settings and work alike). */
export const WORK_KEYS = PARTS.map(([k]) => k);
export const SETTING_KEYS = ['units', 'dirMode', 'secDecimals', 'coordDecimals'];

const count = (j, k) => (Array.isArray(j?.[k]) ? j[k].length : 0);

/** True when the job holds any work at all. */
export const hasWork = (j) => WORK_KEYS.some((k) => count(j, k) > 0);

/** "2 traverses · 14 points · 3 photos", or "Empty" when there's nothing yet. */
export function workSummary(j, max = 4) {
  const parts = PARTS.filter(([k]) => count(j, k)).map(([k, one, many]) => `${count(j, k)} ${count(j, k) === 1 ? one : many}`);
  if (!parts.length) return 'Empty';
  return parts.length > max ? `${parts.slice(0, max).join(' · ')} · more` : parts.join(' · ');
}

/** The job's number and name together, as a surveyor reads them: "26-104 Smith boundary". */
export const jobTitle = (j) => (j.quick ? 'No job' : [j.client, j.name].filter((s) => String(s || '').trim()).join(' ') || 'Untitled job');

/**
 * Make a new job from the New job form.
 * `fields` holds name, number, clientName, location, units and dirMode.
 * With `moveFrom` (the no-job workspace) its work and settings move into the new job and it is left empty.
 */
export function startJob(fields, moveFrom = null) {
  const name = String(fields.name || '').trim(), number = String(fields.number || '').trim();
  const j = newJob(name || number || 'New job');
  j.client = name ? number : '';   // `client` has always held the job number
  j.clientName = String(fields.clientName || '').trim();
  j.location = String(fields.location || '').trim();
  if (moveFrom) {
    for (const k of SETTING_KEYS) if (moveFrom[k] != null) j[k] = moveFrom[k];
    for (const k of WORK_KEYS) if (Array.isArray(moveFrom[k])) { j[k] = moveFrom[k]; moveFrom[k] = []; }
  }
  if (fields.units) j.units = fields.units;
  if (fields.dirMode) j.dirMode = fields.dirMode;
  j.used = new Date().toISOString();
  return j;
}

/** The no-job workspace first, then jobs most recently opened first. */
export function sortJobs(jobs) {
  const when = (j) => Date.parse(j.used || j.created) || 0;
  return [...jobs].sort((a, b) => (b.quick ? 1 : 0) - (a.quick ? 1 : 0) || (a.example ? 1 : 0) - (b.example ? 1 : 0) || when(b) - when(a));
}

/** Jobs whose name, number, client or location contains every word typed. */
export function filterJobs(jobs, q) {
  const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return jobs;
  return jobs.filter((j) => {
    const hay = [j.name, j.client, j.clientName, j.location].join(' ').toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
