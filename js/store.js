// Saves jobs in this browser. Every read and write is guarded, because
// storage can be blocked (private windows, embedded previews).

const KEY = 'surveybuddy.v1';
let memory = null; // fallback when storage is unavailable
let storageWorks = true;

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

function blank() {
  return { version: 1, jobs: [], ui: {} };
}

export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const data = JSON.parse(raw);
      if (data && Array.isArray(data.jobs)) { memory = data; return data; }
    }
  } catch { storageWorks = false; }
  if (!memory) memory = blank();
  return memory;
}

const saveListeners = [];
/** Run `fn(data)` after every save (cloud backup uses this to notice changes). */
export const onSave = (fn) => { saveListeners.push(fn); };

export function save(data) {
  memory = data;
  try { localStorage.setItem(KEY, JSON.stringify(data)); storageWorks = true; }
  catch { storageWorks = false; }
  for (const fn of saveListeners) { try { fn(data); } catch { /* a listener must never break saving */ } }
  return storageWorks;
}

export const canPersist = () => storageWorks;

export function newJob(name = 'New job') {
  return {
    id: uid(),
    name,
    client: '',
    created: new Date().toISOString(),
    units: 'ft',          // 'ft' or 'm'
    dirMode: 'bearing',   // 'bearing' or 'azimuth'
    secDecimals: 0,       // seconds shown on angles
    coordDecimals: 3,
    points: [],           // { name, n, e, z, desc }
    traverses: [],
    levels: [],
    sewers: [],
    notes: [],            // field notes { id, time, text, tag }
    ties: [],             // control points with ties
    photos: [],           // photo info; the pictures live in IndexedDB
    example: false,
  };
}

export function newTraverse(name = 'Traverse 1') {
  return {
    id: uid(),
    name,
    kind: 'loop',
    method: 'interior',
    turn: 'cw',
    adjust: 'lsq',
    startName: '1', startN: '', startE: '',
    firstDir: '', bsDir: '',
    endName: '', endN: '', endE: '',
    closeAngle: '', closeDir: '',
    rows: [
      { to: '2', angle: '', dir: '', dist: '' },
      { to: '3', angle: '', dir: '', dist: '' },
      { to: '4', angle: '', dir: '', dist: '' },
    ],
  };
}

export function newLevel(name = 'Level run 1') {
  return {
    id: uid(),
    name,
    kind: 'loop',
    startElev: '', endElev: '',
    length: '', order: 'third', customK: '',
    adjust: 'setups',
    rows: [
      { sta: 'BM', bs: '', fs: '', is: '', desc: '' },
      { sta: 'TP1', bs: '', fs: '', is: '', desc: '' },
      { sta: 'BM', bs: '', fs: '', is: '', desc: '' },
    ],
  };
}

export const newPipe = () => ({ dir: '', size: '', material: '', md: '', to: '', length: '', notes: '' });
export const newStructure = (name = 'MH-1') => ({ id: uid(), name, type: 'SMH', rim: '', sump: '', notes: '', pipes: [newPipe(), newPipe()] });

export function newSewer(name = 'Sewer sheet 1') {
  return { id: uid(), name, structures: [newStructure('MH-1')] };
}

export const newTie = () => ({ object: '', dist: '', dir: '', pt: '', n: '', e: '' });
export const newControl = (name = 'CP-1') => ({ id: uid(), name, mark: 'Mag nail', n: '', e: '', z: '', location: '', notes: '', ties: [newTie(), newTie(), newTie()] });

/** An example job so the app opens showing what it does. Clearly named as an example. */
export function exampleJob() {
  const job = newJob('Example: Lot 14 boundary');
  job.client = 'Sample data';
  job.example = true;
  const t = newTraverse('Boundary loop');
  Object.assign(t, {
    kind: 'loop', method: 'interior', turn: 'cw',
    startName: '1', startN: '5000.000', startE: '5000.000',
    firstDir: 'N12.1453E',
    rows: [
      { to: '2', angle: '100.5815', dir: '', dist: '421.953' },
      { to: '3', angle: '100.1948', dir: '', dist: '431.390' },
      { to: '4', angle: '116.2623', dir: '', dist: '323.904' },
      { to: '5', angle: '98.5046', dir: '', dist: '423.056' },
      { to: '1', angle: '123.2456', dir: '', dist: '328.357' },
    ],
  });
  job.traverses.push(t);
  const l = newLevel('Sewer rim run');
  Object.assign(l, {
    kind: 'loop', startElev: '102.450', length: '1350', order: 'third',
    rows: [
      { sta: 'BM 1 (IP)', bs: '4.512', fs: '', is: '', desc: 'Iron pipe, top' },
      { sta: 'TP1', bs: '3.887', fs: '2.210', is: '', desc: '' },
      { sta: 'MH-7 RIM', bs: '', fs: '', is: '1.950', desc: 'Sanitary MH rim' },
      { sta: 'MH-8 RIM', bs: '', fs: '', is: '2.645', desc: 'Sanitary MH rim' },
      { sta: 'TP2', bs: '1.236', fs: '5.104', is: '', desc: '' },
      { sta: 'BM 1 (IP)', bs: '', fs: '2.326', is: '', desc: 'Close' },
    ],
  });
  job.levels.push(l);
  const sw = newSewer('Main St sanitary');
  sw.structures = [
    { ...newStructure('MH-7'), type: 'SAN', rim: '104.239', sump: '7.10', notes: 'Bench OK',
      pipes: [
        { dir: 'N', size: '8', material: 'PVC', md: '6.42', to: 'MH-8', length: '', notes: 'Out' },
        { dir: 'S', size: '8', material: 'PVC', md: '6.31', to: 'MH-6', length: '', notes: 'In' },
      ] },
    { ...newStructure('MH-8'), type: 'SAN', rim: '103.544', sump: '', notes: '',
      pipes: [
        { dir: 'S', size: '8', material: 'PVC', md: '6.83', to: 'MH-7', length: '214.6', notes: 'In' },
        { dir: 'E', size: '6', material: 'PVC', md: `6'2"`, to: '', length: '', notes: 'Service' },
      ] },
  ];
  job.sewers.push(sw);
  const cp = newControl('100');
  Object.assign(cp, { mark: 'Mag nail', n: '5250.250', e: '4880.100', z: '104.12', location: 'East edge of asphalt drive, 40 ft south of mailbox',
    ties: [
      { object: 'Fire hydrant, center of bonnet', dist: '18.42', dir: 'N 32 15 E' },
      { object: 'Utility pole #4471, face', dist: '27.06', dir: 'S 61 40 E' },
      { object: 'Mailbox post, center', dist: '40.15', dir: 'N' },
    ] });
  job.ties.push(cp);
  const t0 = new Date(); t0.setHours(7, 45, 0, 0);
  const at = (min) => new Date(t0.getTime() + min * 60000).toISOString();
  job.notes.push(
    { id: uid(), time: at(0), tag: 'Weather', text: 'Clear, 38F, light wind from NW' },
    { id: uid(), time: at(2), tag: 'Crew', text: 'Party chief + rod. Total station and digital level' },
    { id: uid(), time: at(35), tag: 'Found', text: 'Iron pipe at point 1, 1" OD, 0.3 ft below grade' },
    { id: uid(), time: at(80), tag: 'Set', text: 'Mag nail CP 100 in drive, tied out (see control ties)' },
  );
  job.points.push(
    { name: '1', n: 5000, e: 5000, z: 102.45, desc: 'IRON PIPE FND' },
    { name: '100', n: 5250.25, e: 4880.1, z: 104.12, desc: 'CTRL MAG NAIL' },
  );
  return job;
}

export function exportJSON(data) {
  return JSON.stringify({ app: 'Survey Sam', exported: new Date().toISOString(), ...data }, null, 2);
}

/** Merge jobs from a backup file. Jobs with the same id are replaced. */
export function importJSON(data, text) {
  const parsed = JSON.parse(text);
  const jobs = Array.isArray(parsed) ? parsed : parsed.jobs;
  if (!Array.isArray(jobs)) throw new Error('That file has no jobs in it.');
  let added = 0;
  for (const j of jobs) {
    if (!j || !j.id || !j.name) continue;
    const i = data.jobs.findIndex((x) => x.id === j.id);
    if (i >= 0) data.jobs[i] = j; else data.jobs.push(j);
    added++;
  }
  return added;
}
