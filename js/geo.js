// Phone GPS tags for notes, photos and control points, and links to open a
// spot in Google Maps. A phone fix is approximate (a few meters at best), so
// it is for finding a point again, never for locating one.
import { fixed } from './num.js';

export const GPS_NOTE = 'Phone GPS is approximate, often 3 to 15 m (10 to 50 ft) and worse near buildings or trees. Use it to find a point again, not to locate it.';

/** Above this many meters a fix is flagged as rough. */
export const ROUGH_ACC_M = 30;

const M_PER_FT = 0.3048;

/**
 * A clean location record from a browser position or a plain object:
 * { lat, lon, acc (m, or null when typed), alt (m, optional), time, src: 'gps' | 'typed' | 'exif' }.
 * 'exif' is read from the photo file itself (the camera's own GPS when the picture was taken).
 * Returns null when the latitude or longitude is missing or out of range.
 */
export function cleanFix(p, { src = 'gps', time } = {}) {
  const c = p?.coords || p || {};
  const lat = Number(c.latitude ?? c.lat), lon = Number(c.longitude ?? c.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const acc = Number(c.accuracy ?? c.acc);
  const alt = Number(c.altitude ?? c.alt);
  const out = { lat, lon, acc: Number.isFinite(acc) && acc > 0 ? acc : null, time: time || (p?.timestamp ? new Date(p.timestamp).toISOString() : new Date().toISOString()), src };
  if (c.altitude != null || c.alt != null) { if (Number.isFinite(alt)) out.alt = alt; }
  return out;
}

/** Latitude and longitude in decimal degrees, e.g. "40.712776, -74.005974" (6 places is about 0.1 m). */
export function formatLatLon(g, places = 6) {
  if (!g) return '';
  return `${fixed(g.lat, places)}, ${fixed(g.lon, places)}`;
}

/** Accuracy as "±6 m" or "±20 ft", rounded to whole units. Empty when unknown. */
export function accuracyText(g, units = 'm') {
  if (!g || !(g.acc > 0)) return '';
  return units === 'ft' ? `±${fixed(g.acc / M_PER_FT, 0)} ft` : `±${fixed(g.acc, 0)} m`;
}

export const isRough = (g) => !!g && g.acc > ROUGH_ACC_M;

/** One line for sheets and reports: "40.712776, -74.005974 ±6 m (phone GPS)". */
export function geoText(g, units = 'm') {
  if (!g) return '';
  const acc = accuracyText(g, units);
  return `${formatLatLon(g)}${acc ? ` ${acc}` : ''} (${sourceText(g)})`;
}

/** Where a location came from, in words: "photo GPS", "phone GPS" or "entered". */
export function sourceText(g) {
  if (!g) return '';
  return g.src === 'exif' ? 'photo GPS' : g.src === 'typed' ? 'entered' : 'phone GPS';
}

const ll = (g) => encodeURIComponent(`${fixed(g.lat, 6)},${fixed(g.lon, 6)}`);

/** Opens a pin at the spot in Google Maps (the app on phones that have it, the website otherwise). */
export const mapsUrl = (g) => `https://www.google.com/maps/search/?api=1&query=${ll(g)}`;

/** Driving directions from where you are to the spot. */
export const directionsUrl = (g) => `https://www.google.com/maps/dir/?api=1&destination=${ll(g)}&travelmode=driving`;

/**
 * Read a typed latitude and longitude. Takes decimal degrees ("40.7128, -74.0060"),
 * degrees-minutes-seconds with N/S/E/W ("40 42 46.1 N 74 0 21.6 W", "N40°42'46.1\" W74°00'21.6\"")
 * or degrees and decimal minutes. Returns { lat, lon } or null.
 */
export function parseLatLon(text) {
  const s = String(text ?? '').trim().toUpperCase();
  if (!s || /[^\dNSEW\s.,;+\-°º'′"″]/.test(s)) return null;
  const toks = (t) => t.match(/[NSEW]|[+-]?(?:\d+\.?\d*|\.\d+)/g) || [];
  let lat, lon;
  const halves = s.split(/[,;]/);
  if (halves.length === 2) [lat, lon] = halves.map(toks);
  else if (halves.length === 1) {
    const t = toks(s);
    const ns = t.findIndex((x) => x === 'N' || x === 'S');
    const ew = t.findIndex((x) => x === 'E' || x === 'W');
    if (ns >= 0 && ew >= 0) {
      const cut = ns === 0 ? ew : ns + 1; // N40 .. W74 or 40 .. N 74 .. W
      [lat, lon] = [t.slice(0, cut), t.slice(cut)];
    } else if (ns < 0 && ew < 0 && t.length % 2 === 0 && t.length <= 6) {
      [lat, lon] = [t.slice(0, t.length / 2), t.slice(t.length / 2)];
    } else return null;
  } else return null;
  const one = (t, pos, neg) => {
    let sign = 1;
    const letters = t.filter((x) => /[NSEW]/.test(x));
    if (letters.length > 1 || (letters.length && letters[0] !== pos && letters[0] !== neg)) return NaN;
    if (letters.length && t[0] !== letters[0] && t[t.length - 1] !== letters[0]) return NaN;
    if (letters[0] === neg) sign = -1;
    const nums = t.filter((x) => !/[NSEW]/.test(x));
    if (!nums.length || nums.length > 3) return NaN;
    const [d, m = 0, sec = 0] = nums.map(Number);
    if (nums.slice(1).some((x) => /^[+-]/.test(x)) || m >= 60 || sec >= 60) return NaN;
    if (d < 0 || /^-/.test(nums[0])) { if (letters.length) return NaN; sign = -1; } // "-74 W" is ambiguous
    if (nums.length > 1 && !Number.isInteger(d)) return NaN;
    return sign * (Math.abs(d) + m / 60 + sec / 3600);
  };
  const a = one(lat, 'N', 'S'), o = one(lon, 'E', 'W');
  if (!Number.isFinite(a) || !Number.isFinite(o) || Math.abs(a) > 90 || Math.abs(o) > 180) return null;
  return { lat: a, lon: o };
}

/** What to tell the user when the browser can't give a fix. */
export function fixErrorText(err) {
  switch (err?.code) {
    case 1: return 'Location is blocked for this site. Allow it in your browser or phone settings to tag locations.';
    case 2: return 'No GPS fix right now. Try again in the open, away from buildings.';
    case 3: return 'GPS took too long. Try again in the open.';
    default: return err?.message || 'Location is not available on this device.';
  }
}

/**
 * Ask the phone for a fix. Resolves with a cleanFix() record, or rejects with
 * an Error whose message is ready to show. The browser asks permission the first time.
 */
export function getFix({ timeout = 20000, maxAge = 15000 } = {}) {
  return new Promise((resolve, reject) => {
    const geo = typeof navigator !== 'undefined' ? navigator.geolocation : null;
    if (!geo) { reject(new Error('This browser cannot share its location.')); return; }
    geo.getCurrentPosition(
      (p) => { const g = cleanFix(p); if (g) resolve(g); else reject(new Error('The phone gave an unusable location.')); },
      (e) => reject(new Error(fixErrorText(e))),
      { enableHighAccuracy: true, timeout, maximumAge: maxAge },
    );
  });
}
