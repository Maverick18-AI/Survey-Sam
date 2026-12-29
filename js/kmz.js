// Points as a KMZ file for Google Earth (and Google Maps, My Maps, most GIS).
// Pure functions with no page code, so they can be tested in Node.
//
// A KMZ is a zip holding doc.kml plus any pictures it uses. The points' northing
// and easting have to become latitude and longitude first, one of two ways:
//   state plane   job.geoRef { mode: 'spc', zone, units }, shared with Boundary notes
//   local coords  fitted from points whose lat/long is known: the ones typed for the
//                 export (job.kmz.anchors), or else monuments and control ties with GPS
//
//   job.kmz = { anchors: [{ pt, ll, file }] }   file = id of the imported file the
//                                               point is in, or '' for the job's own
import { geoRefFor, matchedPairs, fitLocal } from './monuments.js';
import { findPoint } from './files.js';
import { parseLatLon } from './geo.js';
import { US_FT, unitFactor } from './spcs.js';
import { fixed } from './num.js';

// Number('') is 0, so blanks are checked first.
const numOf = (v) => (v == null || String(v).trim() === '' ? NaN : Number(v));
const key = (s) => String(s ?? '').trim().toUpperCase();

/** Points that have both a northing and an easting. */
export const mappable = (points) => (points || []).filter((p) => Number.isFinite(numOf(p.n)) && Number.isFinite(numOf(p.e)));

/**
 * True when most coordinates are too small to be state plane. Every NAD83 zone puts
 * its middle at least 100,000 m east, so small eastings mean a 5000/5000 type job.
 */
export function looksLocal(points) {
  const p = mappable(points);
  return p.length > 0 && p.filter((q) => Math.abs(numOf(q.n)) < 30000 && Math.abs(numOf(q.e)) < 30000).length > p.length / 2;
}

/** The point an anchor names: in its own file first, then wherever the tools look. */
export function anchorPoint(job, a) {
  if (!key(a?.pt)) return undefined;
  const f = a.file ? (job.files || []).find((x) => x.id === a.file) : null;
  return f?.points.find((p) => key(p.name) === key(a.pt)) || findPoint(job, a.pt);
}

function anchorPairs(job) {
  const out = [];
  for (const a of job.kmz?.anchors || []) {
    const g = parseLatLon(a.ll), p = anchorPoint(job, a);
    if (g && p && mappable([p]).length) out.push({ lat: g.lat, lon: g.lon, n: numOf(p.n), e: numOf(p.e) });
  }
  return out;
}

function gpsPairs(job) {
  const ties = (job.ties || []).filter((c) => c.geo && mappable([c]).length)
    .map((c) => ({ lat: c.geo.lat, lon: c.geo.lon, n: numOf(c.n), e: numOf(c.e) }));
  return [...matchedPairs(job, findPoint), ...ties];
}

/**
 * How this job's N/E become lat/long: { kind: 'spc' | 'anchors' | 'gps', label, units,
 * toGeo(n, e), fit? }, or null when there is nothing to go on yet.
 */
export function kmzRef(job) {
  if (job.geoRef?.mode === 'spc') {
    const r = geoRefFor(job, findPoint);
    return r && { kind: 'spc', label: r.label, units: r.units, toGeo: r.toGeo };
  }
  const typed = anchorPairs(job);
  const fit = fitLocal(typed.length ? typed : gpsPairs(job), job.units);
  if (!fit) return null;
  const s = fit.n === 1 ? '' : 's';
  return {
    kind: typed.length ? 'anchors' : 'gps', fit, units: job.units === 'm' ? 'm' : 'usft', toGeo: fit.unmap,
    label: typed.length ? `Local coordinates placed from ${fit.n} known point${s}` : `Local coordinates placed from ${fit.n} monument or control point GPS location${s}`,
  };
}

/** Points with their spot on the earth: [{ name, desc, n, e, z, lat, lon }]. Ones that can't be placed are left out. */
export function placePoints(points, ref) {
  const out = [];
  for (const p of mappable(points)) {
    const n = numOf(p.n), e = numOf(p.e), g = ref.toGeo(n, e);
    if (g && Number.isFinite(g.lat) && Number.isFinite(g.lon) && Math.abs(g.lat) <= 90 && Math.abs(g.lon) <= 180) {
      out.push({ name: String(p.name ?? ''), desc: String(p.desc ?? ''), n, e, z: numOf(p.z), lat: g.lat, lon: g.lon });
    }
  }
  return out;
}

// ---------- KML ----------
// XML has no way to write most control characters, and one would make the whole file unreadable.
const xml = (s) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
  .replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * KML text for placed points. Pins sit on the ground: Earth's terrain and a job's
 * elevations rarely agree, so using them as heights would bury or float the pins.
 * The surveyed elevation is in each pin's details instead.
 */
export function pointsToKML(placed, { name = 'Points', note = '', units = 'usft', decimals = 3 } = {}) {
  const u = units === 'm' ? 'm' : 'ft', f = units === 'm' ? 1 : unitFactor(units) || US_FT;
  const marks = placed.map((p) => {
    const z = Number.isFinite(p.z);
    // The details are HTML inside XML, so text from the job is escaped once for each.
    const lines = [p.desc && `<b>${xml(p.desc)}</b>`, `N ${fixed(p.n, decimals)} ${u}`, `E ${fixed(p.e, decimals)} ${u}`, z && `Elev ${fixed(p.z, decimals)} ${u}`].filter(Boolean);
    return `<Placemark><name>${xml(p.name)}</name><styleUrl>#pt</styleUrl><description>${xml(lines.join('<br>'))}</description>`
      + `<Point><altitudeMode>clampToGround</altitudeMode><coordinates>${p.lon.toFixed(9)},${p.lat.toFixed(9)},${z ? (p.z * f).toFixed(3) : 0}</coordinates></Point></Placemark>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
<Document>
<name>${xml(name)}</name>
${note ? `<description>${xml(xml(note))}</description>\n` : ''}<Style id="pt"><IconStyle><scale>0.9</scale><Icon><href>files/point.png</href></Icon><hotSpot x="0.5" y="0.5" xunits="fraction" yunits="fraction"/></IconStyle><LabelStyle><scale>0.8</scale></LabelStyle></Style>
${marks.join('\n')}
</Document>
</kml>
`;
}

// The pin, packed in the file so it shows with no signal: a 48 px orange target.
const ICON = 'iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAMAAABg3Am1AAAASFBMVEUXKSLvXRgIKRgQIxxZZ2Ln3tibo6APIhv1kGD4s5H6x69dOR4AVQD0fEMyQjw6SkR7Qh++w8G6wL4AAADyZSL9/fwDFxARJB1Cli6FAAAAGHRSTlP0/xCg/f/+Yf////8D//39////AP///fiMY22kAAABjElEQVR42u2V7XaCMAyG008KiLqpyf3f6ZJSoe0Ksu3sn/kjB/M0n32B2w8N3sBvAV38HIqg2Q5H0J2BaKbTBwDN3oTRCMjoV0BHgAjWem+tPFG3Dxg+3Xr3iOa8ZaQKAkVzDCD4R2YeagLK8/EcT3dD3w/zk2XidmoDXfIfwl2JTYMgTHTtCJoIxD8odY+mVBACkHQD0BLAR//7YmqSrJCypCALgLbyZyLEpLIQkFfAAYbCn4leQnAVugK4pbGCUAOKQ5xxzWmNAJKRS35XgDERLjaqUXQEUkZXJMJxyckj6BbAJfQzACSmnmX7rOo/AJSlNB5IKRWdmjQSPYseykEUbc3mtq4Hv7xwW2vgtDs4+j64rdWYNlcj3p5P/nvKl0/G5qi9fBJCqsjXe3KxguZ6z+snSfEwkvXpApmdK2rn69+H0Mf7VvuXgBYR+MhFwF0QYFsEIoF2QZylXZmZhYxl78w6xkp2YfEj81oqRfueWvlaKpMY864eFeNF7Tf0Hra/J+0vyvuz+y/AF4pLmpg4/6t0AAAAAElFTkSuQmCC';

// ---------- zip ----------
const CRC = Uint32Array.from({ length: 256 }, (_, i) => {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
export function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A zip of [[path, Uint8Array]], stored without compression (every zip reader takes that). */
export function zip(files, date = new Date()) {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = (Math.max(0, date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const record = (fields) => { // [value, bytes] little endian
    const out = [];
    for (const [v, size] of fields) for (let i = 0; i < size; i++) out.push((v >>> (8 * i)) & 255);
    return Uint8Array.from(out);
  };
  const parts = [], dir = [];
  let at = 0;
  const push = (b) => { parts.push(b); at += b.length; };
  for (const [path, data] of files) {
    const name = new TextEncoder().encode(path);
    // version, flags (UTF-8 names), method 0, time, date, crc, packed size, size, name length, extra length
    const common = [[20, 2], [0x0800, 2], [0, 2], [time, 2], [day, 2], [crc32(data), 4], [data.length, 4], [data.length, 4], [name.length, 2], [0, 2]];
    dir.push(record([[0x02014b50, 4], [20, 2], ...common, [0, 2], [0, 2], [0, 2], [0, 4], [at, 4]]), name);
    push(record([[0x04034b50, 4], ...common])); push(name); push(data);
  }
  const start = at;
  dir.forEach(push);
  push(record([[0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2], [at - start, 4], [start, 4], [0, 2]]));
  const out = new Uint8Array(at);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** The KMZ file's bytes for placed points. */
export const makeKMZ = (placed, opts = {}) => zip([
  ['doc.kml', new TextEncoder().encode(pointsToKML(placed, opts))],
  ['files/point.png', Uint8Array.from(atob(ICON), (c) => c.charCodeAt(0))],
], opts.date);
