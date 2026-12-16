// Read the GPS position and time a photo was taken from its EXIF data, and
// write a GPS block back into a JPEG. Works on plain bytes, so it runs in the
// browser and in tests. Handles JPEG and HEIC (both keep EXIF as a TIFF block
// after "Exif\0\0"). Photos shrunk on a canvas lose their EXIF, so the app reads
// it from the original file first and writes it back when a photo is saved out.

const EXIF_ID = [0x45, 0x78, 0x69, 0x66, 0, 0]; // "Exif\0\0"
const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

/** Find the start of the TIFF block that follows "Exif\0\0". Returns -1 when there is none. */
function findTiff(b) {
  outer: for (let i = 0; i + 14 < b.length; i++) {
    if (b[i] !== 0x45) continue;
    for (let k = 1; k < 6; k++) if (b[i + k] !== EXIF_ID[k]) continue outer;
    const t = i + 6;
    if ((b[t] === 0x49 && b[t + 1] === 0x49 && b[t + 2] === 42 && b[t + 3] === 0)
      || (b[t] === 0x4D && b[t + 1] === 0x4D && b[t + 2] === 0 && b[t + 3] === 42)) return t;
  }
  return -1;
}

/** Read one IFD into a map of tag -> value (numbers, arrays of numbers, or strings). */
function readIfd(dv, tiff, off, le) {
  const out = new Map();
  if (off <= 0 || tiff + off + 2 > dv.byteLength) return out;
  const n = dv.getUint16(tiff + off, le);
  for (let k = 0; k < n; k++) {
    const e = tiff + off + 2 + k * 12;
    if (e + 12 > dv.byteLength) break;
    const tag = dv.getUint16(e, le), type = dv.getUint16(e + 2, le), count = dv.getUint32(e + 4, le);
    const size = TYPE_SIZE[type];
    if (!size || count > 4096) continue;
    const at = size * count <= 4 ? e + 8 : tiff + dv.getUint32(e + 8, le);
    if (at + size * count > dv.byteLength) continue;
    const vals = [];
    for (let m = 0; m < count; m++) {
      const p = at + m * size;
      if (type === 1 || type === 2 || type === 7) vals.push(dv.getUint8(p));
      else if (type === 3) vals.push(dv.getUint16(p, le));
      else if (type === 4) vals.push(dv.getUint32(p, le));
      else if (type === 9) vals.push(dv.getInt32(p, le));
      else if (type === 5) { const d = dv.getUint32(p + 4, le); vals.push(d ? dv.getUint32(p, le) / d : NaN); }
      else if (type === 10) { const d = dv.getInt32(p + 4, le); vals.push(d ? dv.getInt32(p, le) / d : NaN); }
    }
    out.set(tag, type === 2 ? String.fromCharCode(...vals).replace(/\0+$/, '') : (count === 1 ? vals[0] : vals));
  }
  return out;
}

const dms = (v) => (Array.isArray(v) && v.length ? v[0] + (v[1] || 0) / 60 + (v[2] || 0) / 3600 : Number(v));

/** "2026:12:15 14:03:22" (local camera time, no zone) -> Date, or null. */
function exifDate(s) {
  const m = /^(\d{4}):(\d\d):(\d\d)[ T](\d\d):(\d\d):(\d\d)/.exec(String(s || ''));
  if (!m) return null;
  const d = new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  return Number.isNaN(d.getTime()) || +m[1] < 1990 ? null : d;
}

/**
 * Read a photo's EXIF. Returns { gps, taken } where gps is
 * { lat, lon, alt?, acc? } or null, and taken is the Date the photo was taken or null.
 * Returns { gps: null, taken: null } for files with no EXIF (screenshots, stripped uploads).
 */
export function readExif(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const none = { gps: null, taken: null };
  const tiff = findTiff(b);
  if (tiff < 0) return none;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const le = b[tiff] === 0x49;
  const ifd0 = readIfd(dv, tiff, dv.getUint32(tiff + 4, le), le);
  const sub = ifd0.has(0x8769) ? readIfd(dv, tiff, ifd0.get(0x8769), le) : new Map();
  const taken = exifDate(sub.get(0x9003)) || exifDate(sub.get(0x9004)) || exifDate(ifd0.get(0x0132));
  let gps = null;
  if (ifd0.has(0x8825)) {
    const g = readIfd(dv, tiff, ifd0.get(0x8825), le);
    let lat = dms(g.get(2)), lon = dms(g.get(4));
    if (String(g.get(1) || '').toUpperCase() === 'S') lat = -lat;
    if (String(g.get(3) || '').toUpperCase() === 'W') lon = -lon;
    // 0,0 is what some phones write when they had no fix.
    if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0)) {
      gps = { lat, lon };
      const alt = Number(g.get(6));
      if (Number.isFinite(alt)) gps.alt = g.get(5) === 1 ? -alt : alt;
      const acc = Number(g.get(0x1F));
      if (Number.isFinite(acc) && acc > 0) gps.acc = acc;
    }
  }
  return { gps, taken };
}

/** Read the EXIF of a File or Blob. Never throws. */
export async function readExifFile(file) {
  try {
    // EXIF sits near the start of a JPEG; HEIC can keep it further in, so fall back to the whole file.
    const head = readExif(await file.slice(0, 256 * 1024).arrayBuffer());
    if (head.gps || head.taken || file.size <= 256 * 1024 || file.size > 40e6) return head;
    return readExif(await file.arrayBuffer());
  } catch { return { gps: null, taken: null }; }
}

// ---------- writing ----------

/** Degrees as three EXIF rationals [d,1, m,1, s*10000,10000]. */
function toDms(v) {
  const a = Math.abs(v);
  let d = Math.floor(a), m = Math.floor((a - d) * 60), s = Math.round(((a - d) * 60 - m) * 60 * 10000);
  if (s >= 600000) { s -= 600000; m += 1; }
  if (m >= 60) { m -= 60; d += 1; }
  return [d, 1, m, 1, s, 10000];
}

/** Build an APP1 EXIF segment (big-endian) that holds only a GPS block. */
export function gpsSegment(g) {
  const ent = []; // [tag, type, count, valueBytes]
  const ascii = (s) => [...s].map((c) => c.charCodeAt(0)).concat(0);
  const rat = (arr) => arr.flatMap((x) => [x >>> 24 & 255, x >>> 16 & 255, x >>> 8 & 255, x & 255]);
  ent.push([0, 1, 4, [2, 3, 0, 0]]);
  ent.push([1, 2, 2, ascii(g.lat < 0 ? 'S' : 'N')]);
  ent.push([2, 5, 3, rat(toDms(g.lat))]);
  ent.push([3, 2, 2, ascii(g.lon < 0 ? 'W' : 'E')]);
  ent.push([4, 5, 3, rat(toDms(g.lon))]);
  if (Number.isFinite(g.alt)) {
    ent.push([5, 1, 1, [g.alt < 0 ? 1 : 0]]);
    ent.push([6, 5, 1, rat([Math.round(Math.abs(g.alt) * 100), 100])]);
  }
  if (g.acc > 0) ent.push([0x1F, 5, 1, rat([Math.round(g.acc * 100), 100])]);
  const ifd0At = 8, ifd0Len = 2 + 12 + 4;
  const gpsAt = ifd0At + ifd0Len, gpsLen = 2 + ent.length * 12 + 4;
  let dataAt = gpsAt + gpsLen;
  const tiff = [];
  const u16 = (v) => tiff.push(v >>> 8 & 255, v & 255);
  const u32 = (v) => tiff.push(v >>> 24 & 255, v >>> 16 & 255, v >>> 8 & 255, v & 255);
  tiff.push(0x4D, 0x4D); u16(42); u32(ifd0At);
  u16(1); u16(0x8825); u16(4); u32(1); u32(gpsAt); u32(0);
  u16(ent.length);
  const extra = [];
  for (const [tag, type, count, val] of ent) {
    u16(tag); u16(type); u32(count);
    if (val.length <= 4) { tiff.push(...val, ...Array(4 - val.length).fill(0)); }
    else { u32(dataAt); extra.push(...val); dataAt += val.length; }
  }
  u32(0);
  tiff.push(...extra);
  const body = [...EXIF_ID, ...tiff];
  const len = body.length + 2;
  return new Uint8Array([0xFF, 0xE1, len >>> 8 & 255, len & 255, ...body]);
}

/**
 * Put a GPS block into a JPEG so the lat/long travels with the file (Google Photos,
 * Windows, Maps and CAD read it). Any EXIF block already there is replaced.
 * Returns the original bytes unchanged when they are not a JPEG.
 */
export function writeJpegGps(bytes, g) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (!g || b[0] !== 0xFF || b[1] !== 0xD8) return b;
  const keep = [b.subarray(0, 2)];
  let i = 2, insertAfter = 1; // after SOI, or after JFIF APP0 when there is one
  const parts = [];
  while (i + 4 <= b.length && b[i] === 0xFF) {
    const marker = b[i + 1];
    if (marker === 0xDA || marker === 0xD9) break; // image data starts
    const len = (b[i + 2] << 8) | b[i + 3];
    const seg = b.subarray(i, i + 2 + len);
    const isExif = marker === 0xE1 && seg[4] === 0x45 && seg[5] === 0x78 && seg[6] === 0x69 && seg[7] === 0x66;
    if (!isExif) parts.push(seg);
    if (marker === 0xE0 && parts.length === 1) insertAfter = 2;
    i += 2 + len;
  }
  const seg = gpsSegment(g);
  const head = insertAfter === 2 ? [parts.shift()] : [];
  const pieces = [...keep, ...head, seg, ...parts, b.subarray(i)];
  const out = new Uint8Array(pieces.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of pieces) { out.set(p, at); at += p.length; }
  return out;
}
