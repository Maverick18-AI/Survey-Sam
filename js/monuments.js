// Boundary monument notes: what was found or set at each corner, its photos,
// and the shot in the job's points (or an imported CSV) that located it.
// Pure functions with no page code, so they can be tested in Node.
//
//   job.monuments = [{ id, name, pt, status, type, size, cap, capColor, stamp,
//                      rel, relAmt, cond, held, calc, notes, time, photos: [photoId], geo? }]
//   job.geoRef    = { mode: 'spc' | 'fit', zone, units }   how photo lat/long becomes N/E
//
// Photos stay in job.photos (so the Site photos screen, the photo log and backups
// all include them); a monument keeps their ids. A monument's location is its
// first photo with a location, or its own `geo` when there is no such photo.
import { toGrid, fromGrid, zoneByCode, ZONES, US_FT, INTL_FT } from './spcs.js';
import { inverse } from './cogo.js';
import { formatDirection } from './angles.js';
import { fixed } from './num.js';

const has = (v) => v != null && String(v).trim() !== '';
const csvCell = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

export const STATUS = [
  ['found', 'Found'],
  ['set', 'Set'],
  ['reset', 'Reset'],
  ['notfound', 'Not found'],
  ['destroyed', 'Destroyed'],
];
export const statusLabel = (s) => (STATUS.find((x) => x[0] === s) || STATUS[0])[1];

export const TYPES = ['Iron rod', 'Iron pipe', 'Rebar', 'Concrete monument', 'Stone', 'PK nail', 'Mag nail', 'Drill hole', 'Cut X', 'Disk', 'Axle', 'Railroad spike', 'Wood post'];
export const SIZES = ['1/2"', '5/8"', '3/4"', '1"', '1-1/4"', '2"', '4"x4"', '6"x6"'];
export const CAPS = ['None', 'Plastic cap', 'Aluminum cap', 'Brass cap', 'Disk', 'Tag'];
export const CAP_COLORS = ['Yellow', 'Orange', 'Red', 'Blue', 'Green', 'Pink', 'White', 'Black'];
export const CONDITIONS = ['Good', 'Bent', 'Leaning', 'Disturbed', 'Loose', 'Damaged', 'Buried', 'In fence line'];
export const REL = [['above', 'Above grade'], ['flush', 'Flush'], ['below', 'Below grade']];

export function newMonument(name = '') {
  return {
    id: Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4),
    name, pt: '', status: 'found', type: '', size: '', cap: '', capColor: '', stamp: '',
    rel: '', relAmt: '', cond: '', held: null, calc: '', notes: '',
    time: new Date().toISOString(), photos: [],
  };
}

/** The next "MON n" label after the ones in use. */
export function nextMonName(list) {
  let hi = 0;
  for (const m of list || []) { const x = /^MON\s*(\d+)$/i.exec(String(m.name || '').trim()); if (x) hi = Math.max(hi, +x[1]); }
  return `MON ${hi + 1}`;
}

/** The monument's photos, in its own order, skipping any that were deleted. */
export const monPhotos = (job, m) => (m.photos || []).map((id) => (job.photos || []).find((p) => p.id === id)).filter(Boolean);

/** Where the monument is by GPS: its first photo with a location, else a location saved on it. */
export function monGeo(job, m) {
  const ph = monPhotos(job, m).find((p) => p.geo);
  return ph ? ph.geo : m.geo || null;
}

// ---------- point descriptions that look like monuments ----------
const MON_CODES = /^(IP|IPF|IPS|IPC|IR|IRF|IRS|IRC|IRON|RB|RBF|RBS|REBAR|ROD|PIPE|PIN|CM|CMF|CMS|MON|MONUMENT|CONC|PK|PKF|PKS|MAG|MN|MNF|NAIL|SPIKE|RRS|CAP|DH|DHF|DRILL|XC|XCUT|XF|CUT|CHISEL|STONE|DISK|DISC|FD|FND|BOUND|TACK|AXLE|POB)/;
/** True when a point description reads like a boundary monument (IPF, IRS 5/8, CM, PK, ...). */
export function isMonumentCode(desc) {
  return String(desc || '').toUpperCase().split(/[^A-Z0-9]+/).some((w) => w && MON_CODES.test(w) && w.length <= 9);
}

// ---------- photo lat/long -> job coordinates ----------
const D = Math.PI / 180;
const unitM = (u) => (u === 'm' ? 1 : US_FT); // the job's own units (feet are near enough either way for a fit)

/**
 * A flat local plane (meters east/north) around a center, good for a job site.
 * Uses the ellipsoid's own radii there; a plain sphere is off by up to 3 ft in 1,000.
 */
const radii = (lat) => {
  const e2 = 0.00669438002290, w = 1 - e2 * Math.sin(lat * D) ** 2;
  return { m: 6378137 * (1 - e2) / w ** 1.5, p: (6378137 / Math.sqrt(w)) * Math.cos(lat * D) };
};
const local = (g, c) => { const r = radii(c.lat); return { x: (g.lon - c.lon) * D * r.p, y: (g.lat - c.lat) * D * r.m }; };
const unlocal = (q, c) => { const r = radii(c.lat); return { lat: c.lat + q.y / r.m / D, lon: c.lon + q.x / r.p / D }; };

/**
 * Fit photo lat/long to job coordinates from monuments already matched to a shot.
 * pairs = [{ lat, lon, n, e }] with n/e in the job's units.
 * One pair: shift only (grid north is taken as true north). Two or more: shift and
 * rotation, with the scale fixed by the job's units, since phone GPS is too rough
 * to fit a scale. Returns { n: pairs used, rot (deg), rms (job units), map(lat, lon), unmap(n, e) } or null.
 */
export function fitLocal(pairs, units = 'ft') {
  const ok = (pairs || []).filter((p) => [p.lat, p.lon, p.n, p.e].every(Number.isFinite));
  if (!ok.length) return null;
  const c = { lat: ok.reduce((s, p) => s + p.lat, 0) / ok.length, lon: ok.reduce((s, p) => s + p.lon, 0) / ok.length };
  const k = 1 / unitM(units);
  const u = ok.map((p) => local(p, c)).map((q) => ({ x: q.x * k, y: q.y * k }));
  const ue = u.reduce((s, q) => s + q.x, 0) / ok.length, un = u.reduce((s, q) => s + q.y, 0) / ok.length;
  const we = ok.reduce((s, p) => s + p.e, 0) / ok.length, wn = ok.reduce((s, p) => s + p.n, 0) / ok.length;
  // Rotation that best lines the GPS spread up with the coordinate spread (complex cross product).
  let re = 0, im = 0, spread = 0;
  ok.forEach((p, i) => {
    const ax = u[i].x - ue, ay = u[i].y - un, bx = p.e - we, by = p.n - wn;
    re += bx * ax + by * ay; im += by * ax - bx * ay;
    spread += Math.hypot(ax, ay);
  });
  // Points closer together than a phone can tell apart give no usable rotation.
  const th = ok.length > 1 && spread / ok.length > 15 / unitM(units) ? Math.atan2(im, re) : 0;
  const cos = Math.cos(th), sin = Math.sin(th);
  const map = (lat, lon) => {
    const q = local({ lat, lon }, c), x = q.x * k - ue, y = q.y * k - un;
    return { e: we + x * cos - y * sin, n: wn + x * sin + y * cos };
  };
  const unmap = (n, e) => {
    const x = e - we, y = n - wn;
    return unlocal({ x: (x * cos + y * sin + ue) / k, y: (y * cos - x * sin + un) / k }, c);
  };
  const res = ok.map((p) => { const g = map(p.lat, p.lon); return Math.hypot(g.n - p.n, g.e - p.e); });
  const rms = ok.length > 1 ? Math.sqrt(res.reduce((s, r) => s + r * r, 0) / ok.length) : NaN;
  return { n: ok.length, rot: th / D, rms, rotated: th !== 0, map, unmap };
}

/** Monuments matched to a point that has coordinates, with their GPS: the pairs for fitLocal. */
export function matchedPairs(job, findPoint, { skip } = {}) {
  const out = [];
  for (const m of job.monuments || []) {
    if (m.id === skip || !has(m.pt)) continue;
    const g = monGeo(job, m), p = findPoint(job, m.pt);
    const n = Number(p?.n), e = Number(p?.e);
    if (g && p && Number.isFinite(n) && Number.isFinite(e)) out.push({ lat: g.lat, lon: g.lon, n, e, id: m.id });
  }
  return out;
}

/**
 * How this job turns photo lat/long into N/E, as { kind, label, toGrid(lat, lon), toGeo?(n, e) },
 * or null when it can't yet. `skip` leaves one monument out of a fit (so its own
 * match isn't used to check itself).
 */
export function geoRefFor(job, findPoint, { skip } = {}) {
  const r = job.geoRef || {};
  if (r.mode === 'spc') {
    const z = zoneByCode(r.zone);
    if (!z) return null;
    const u = r.units || (job.units === 'm' ? 'm' : 'usft');
    return {
      kind: 'spc', zone: z, units: u,
      label: `${z.name} state plane (NAD83), ${u === 'm' ? 'meters' : u === 'ift' ? 'international feet' : 'US survey feet'}`,
      toGrid: (lat, lon) => toGrid(z, lat, lon, u),
      toGeo: (n, e) => fromGrid(z, n, e, u),
    };
  }
  const f = fitLocal(matchedPairs(job, findPoint, { skip }), job.units);
  if (!f) return null;
  return {
    kind: 'fit', fit: f,
    label: f.n === 1 ? 'Fitted from 1 matched monument (shift only, assumes grid north)' : `Fitted from ${f.n} matched monuments${Number.isFinite(f.rms) ? `, ±${fixed(f.rms, 1)} ${job.units === 'm' ? 'm' : 'ft'}` : ''}`,
    toGrid: (lat, lon) => f.map(lat, lon),
  };
}

/**
 * The shots nearest a spot, closest first: [{ p, dist }]. Points with no
 * coordinates are skipped. `within` (job units) drops anything farther.
 */
export function nearestShots(points, grid, { limit = 5, within = Infinity } = {}) {
  if (!grid) return [];
  const out = [];
  for (const p of points || []) {
    const n = Number(p.n), e = Number(p.e);
    if (!has(p.n) || !has(p.e) || !Number.isFinite(n) || !Number.isFinite(e)) continue;
    const dist = Math.hypot(n - grid.n, e - grid.e);
    if (dist <= within) out.push({ p, dist, mon: isMonumentCode(p.desc) });
  }
  return out.sort((a, b) => a.dist - b.dist).slice(0, limit);
}

/**
 * Guess the state plane zone and units from photo locations and the job's points:
 * the zone where the photos land closest to shots. spots = [{ lat, lon }].
 * Returns [{ zone, units, dist (median, meters), same: [names of zones with the same projection] }]
 * best first, only those under `within` meters.
 */
export function guessZone(spots, points, { within = 60 } = {}) {
  const pts = (points || []).map((p) => ({ n: Number(p.n), e: Number(p.e) })).filter((p) => Number.isFinite(p.n) && Number.isFinite(p.e));
  const sp = (spots || []).filter((g) => g && Number.isFinite(g.lat) && Number.isFinite(g.lon));
  if (!pts.length || !sp.length) return [];
  const out = [];
  const seen = new Map(); // some zones share one projection (New Jersey and New York East)
  for (const z of ZONES) {
    // Skip zones far from the photos: their projections stretch and can land anywhere.
    if (Math.abs(sp[0].lon - z.lon0) > 8 || Math.abs(sp[0].lat - z.lat0) > 12) continue;
    const sig = JSON.stringify([z.proj, z.lat0, z.lon0, z.k0, z.lat1, z.lat2, z.x0, z.y0]);
    if (seen.has(sig)) { seen.get(sig).push(z.name); continue; }
    const same = [];
    seen.set(sig, same);
    for (const [units, f] of [['usft', US_FT], ['ift', INTL_FT], ['m', 1]]) {
      const d = sp.map((g) => {
        const q = toGrid(z, g.lat, g.lon, units);
        let best = Infinity;
        for (const p of pts) { const x = Math.hypot(p.n - q.n, p.e - q.e); if (x < best) best = x; }
        return best * f;
      }).sort((a, b) => a - b);
      const med = d[Math.floor((d.length - 1) / 2)];
      if (med <= within) out.push({ zone: z, units, dist: med, same });
    }
  }
  // US and international feet differ by 2 ppm, a few feet on state plane values: more
  // than a phone can tell apart. Keep US feet unless international feet are clearly closer.
  const kept = out.filter((r) => r.units !== 'ift' || !out.some((o) => o.zone === r.zone && o.units === 'usft' && o.dist <= r.dist + 3));
  return kept.sort((a, b) => a.dist - b.dist);
}

// ---------- words ----------
/** How far the found monument is from its calculated (record) position: { dist, az, dN, dE } or null. */
export function calcOffset(job, m, findPoint) {
  if (!has(m.calc) || !has(m.pt)) return null;
  const a = findPoint(job, m.calc), b = findPoint(job, m.pt);
  const pa = a && { n: Number(a.n), e: Number(a.e) }, pb = b && { n: Number(b.n), e: Number(b.e) };
  if (!pa || !pb || ![pa.n, pa.e, pb.n, pb.e].every(Number.isFinite)) return null;
  return inverse(pa, pb);
}

/** "0.12 ft N 45°00'00\" E (0.08 N, 0.09 E)" */
export function offsetText(o, units = 'ft', dirMode = 'bearing') {
  if (!o) return '';
  if (o.dist < 0.005) return `0.00 ${units}, on the calculated position`;
  const ns = `${fixed(Math.abs(o.dN), 2)} ${o.dN >= 0 ? 'N' : 'S'}`, ew = `${fixed(Math.abs(o.dE), 2)} ${o.dE >= 0 ? 'E' : 'W'}`;
  return `${fixed(o.dist, 2)} ${units} ${formatDirection(o.az, dirMode, 0)} (${ns}, ${ew})`;
}

/** One plain sentence for a plat or a deed: Found 5/8" iron rod with yellow plastic cap stamped "LS 1234", 0.2 ft below grade, bent. */
export function describe(m, units = 'ft') {
  const what = [m.size, (m.type || 'monument').toLowerCase()].filter(has).join(' ');
  const capOn = has(m.cap) && m.cap !== 'None';
  const cap = capOn ? ` with ${[m.capColor, m.cap].filter(has).join(' ').toLowerCase()}${has(m.stamp) ? ` stamped "${String(m.stamp).trim()}"` : ''}`
    : has(m.stamp) ? ` stamped "${String(m.stamp).trim()}"` : '';
  if (m.status === 'notfound') return `Searched for ${has(m.type) ? what : 'monument'}, not found.`;
  if (m.status === 'destroyed') return `${what[0].toUpperCase()}${what.slice(1)}${cap} found destroyed.`;
  const verb = { found: 'Found', set: 'Set', reset: 'Reset' }[m.status] || 'Found';
  const parts = [`${verb} ${what}${cap}`];
  if (m.rel === 'flush') parts.push('flush with grade');
  else if (m.rel === 'above' || m.rel === 'below') parts.push(`${has(m.relAmt) ? `${String(m.relAmt).trim()} ${units} ` : ''}${m.rel} grade`);
  if (has(m.cond) && m.cond !== 'Good') parts.push(m.cond.toLowerCase());
  return `${parts.join(', ')}.`;
}

export const heldText = (h) => (h === true ? 'Held' : h === false ? 'Not held' : '');

// ---------- export ----------
/**
 * A CSV with one row per monument. ctx = { job, findPoint, ref (geoRefFor), units, dirMode, decimals }.
 */
export function monumentsToCSV(ctx) {
  const { job, findPoint, units = 'ft', dirMode = 'bearing', decimals = 3 } = ctx;
  const head = ['Monument', 'Point', 'Status', 'Type', 'Size', 'Cap', 'Cap color', 'Stamping', 'Grade', 'Condition', 'Held',
    'Northing', 'Easting', 'Elevation', 'Point description', 'Latitude', 'Longitude', 'GPS accuracy (m)', 'GPS source',
    `Photo to shot (${units})`, 'Calc point', `Off calc (${units})`, 'Off calc direction', 'Description', 'Notes', 'Photos', 'Time'];
  const rows = (job.monuments || []).map((m) => {
    const p = has(m.pt) ? findPoint(job, m.pt) : null;
    const g = monGeo(job, m);
    const ref = geoRefFor(job, findPoint, { skip: m.id });
    const q = g && ref ? ref.toGrid(g.lat, g.lon) : null;
    const gap = q && p && has(p.n) ? Math.hypot(Number(p.n) - q.n, Number(p.e) - q.e) : NaN;
    const o = calcOffset(job, m, findPoint);
    const num = (v) => (has(v) && Number.isFinite(Number(v)) ? fixed(Number(v), decimals) : '');
    return [m.name, m.pt, statusLabel(m.status), m.type, m.size, m.cap, m.capColor, m.stamp,
      m.rel === 'flush' ? 'Flush' : m.rel ? `${m.relAmt || ''} ${m.rel}`.trim() : '', m.cond, heldText(m.held),
      p ? num(p.n) : '', p ? num(p.e) : '', p ? num(p.z) : '', p?.desc || '',
      g ? fixed(g.lat, 7) : '', g ? fixed(g.lon, 7) : '', g?.acc ? fixed(g.acc, 0) : '', g ? (g.src === 'exif' ? 'photo' : g.src === 'typed' ? 'entered' : 'phone') : '',
      Number.isFinite(gap) ? fixed(gap, 1) : '', m.calc, o ? fixed(o.dist, 3) : '', o && o.dist > 0 ? formatDirection(o.az, dirMode, 0) : '',
      describe(m, units), m.notes, monPhotos(job, m).length, m.time].map(csvCell).join(',');
  });
  return [head.join(','), ...rows].join('\n');
}
