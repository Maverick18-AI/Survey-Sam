// Angle parsing and formatting for survey work.
// All math in this app uses decimal degrees internally; azimuths are measured
// clockwise from north, 0 to 360.

const RAD = Math.PI / 180;
export const toRad = (d) => d * RAD;
export const toDeg = (r) => r / RAD;

/** Normalize any angle to the range [0, 360). */
export function norm360(d) {
  let x = d % 360;
  if (x < 0) x += 360;
  // Guard against tiny negative zero / 360 from float noise
  if (x >= 360 - 1e-12) x = 0;
  return x;
}

/** Normalize to (-180, 180]. Used for misclosures. */
export function norm180(d) {
  let x = norm360(d);
  if (x > 180) x -= 360;
  return x;
}

/** Build decimal degrees from parts, validating minutes and seconds. */
function fromParts(deg, min, sec, negative) {
  if (![deg, min, sec].every(Number.isFinite)) return NaN;
  if (min < 0 || min >= 60 || sec < 0 || sec >= 60) return NaN;
  const v = Math.abs(deg) + min / 60 + sec / 3600;
  return negative ? -v : v;
}

/**
 * Parse an angle typed by a surveyor. Accepted forms:
 *   45.3015      -> 45°30'15"  (DDD.MMSS, the calculator / data collector style)
 *   45 30 15     -> 45°30'15"
 *   45-30-15     -> 45°30'15"
 *   45°30'15"    -> 45°30'15"
 *   45d30m15s    -> 45°30'15"
 *   45.5d        -> 45.5 decimal degrees (a trailing "d" with nothing after means decimal)
 *   45           -> 45°
 * Returns decimal degrees, or NaN when the text is not a valid angle.
 */
export function parseAngle(text) {
  if (text == null) return NaN;
  let s = String(text).trim();
  if (!s) return NaN;
  let negative = false;
  if (s.startsWith('-')) { negative = true; s = s.slice(1).trim(); }
  else if (s.startsWith('+')) s = s.slice(1).trim();

  // Explicit decimal degrees: "45.5d" or "45.5°" with nothing after
  let m = s.match(/^(\d+(?:\.\d+)?)\s*(?:d|°|deg)$/i);
  if (m) { const v = parseFloat(m[1]); return negative ? -v : v; }

  // DDD.MMSS
  m = s.match(/^(\d+)(?:\.(\d*))?$/);
  if (m) {
    const deg = parseInt(m[1], 10);
    const frac = (m[2] || '').padEnd(4, '0');
    const min = parseInt(frac.slice(0, 2), 10);
    const secStr = frac.slice(2, 4) + (frac.length > 4 ? '.' + frac.slice(4) : '');
    const sec = parseFloat(secStr);
    return fromParts(deg, min, sec, negative);
  }

  // Separated D M S with any of: space, dash, °, ', ", d m s, colon
  const parts = s
    .replace(/[°dD:'’′mM"”″sS-]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length >= 1 && parts.length <= 3 && parts.every((p) => /^\d+(\.\d+)?$/.test(p))) {
    const [d, mi = '0', se = '0'] = parts;
    // Only the last part may carry a decimal
    if (parts.slice(0, -1).some((p) => p.includes('.'))) return NaN;
    return fromParts(parseFloat(d), parseFloat(mi), parseFloat(se), negative);
  }
  return NaN;
}

const CARDINALS = { N: 0, NORTH: 0, E: 90, EAST: 90, S: 180, SOUTH: 180, W: 270, WEST: 270 };

/**
 * Parse a quadrant bearing such as "N45.3015E", "N 45 30 15 E", "S 12°05'00\" W".
 * Due directions are accepted too: "N", "E", "DUE SOUTH", "Due West".
 * Returns the azimuth in decimal degrees, or NaN.
 */
export function parseBearing(text) {
  if (text == null) return NaN;
  const s = String(text).trim().toUpperCase().replace(/\s+/g, ' ');
  // Due directions: "N", "DUE EAST", "Due W"
  const due = s.replace(/^DUE\s*/, '');
  if (due in CARDINALS) return CARDINALS[due];
  const m = s.match(/^([NS])\s*(.+?)\s*([EW])$/);
  if (!m) return NaN;
  const a = parseAngle(m[2]);
  if (!Number.isFinite(a) || a < 0 || a > 90) return NaN;
  const [, ns, , ew] = m;
  if (ns === 'N' && ew === 'E') return norm360(a);
  if (ns === 'S' && ew === 'E') return 180 - a;
  if (ns === 'S' && ew === 'W') return 180 + a;
  return norm360(360 - a); // NW
}

/**
 * Parse a direction: a bearing when it starts with a letter (N, S, or a due
 * direction such as E or DUE WEST), otherwise an azimuth.
 * So a job set to bearings still accepts a typed azimuth, and the other way round.
 */
export function parseDirection(text) {
  if (text == null) return NaN;
  const s = String(text).trim();
  if (/^[NSEWDnsewd]/.test(s)) return parseBearing(s);
  const a = parseAngle(s);
  if (!Number.isFinite(a) || a < 0 || a > 360) return NaN;
  return norm360(a);
}

/** Split decimal degrees into whole degrees, minutes, and rounded seconds, with carry. */
export function toDMS(deg, secDecimals = 0) {
  const f = 10 ** secDecimals;
  let totalSec = Math.round(Math.abs(deg) * 3600 * f) / f;
  // A value that rounds to zero is shown as 0°00'00", never -0°00'00"
  const neg = deg < 0 && totalSec > 0;
  let d = Math.floor(totalSec / 3600);
  totalSec -= d * 3600;
  let m = Math.floor(totalSec / 60 + 1e-9);
  let s = Math.round((totalSec - m * 60) * f) / f;
  if (s >= 60) { s -= 60; m += 1; }
  if (m >= 60) { m -= 60; d += 1; }
  return { neg, d, m, s };
}

const pad2 = (n, decimals = 0) => {
  const str = decimals ? n.toFixed(decimals) : String(Math.round(n));
  const [whole, frac] = str.split('.');
  return whole.padStart(2, '0') + (frac ? '.' + frac : '');
};

/** 45°30'15" */
export function formatDMS(deg, secDecimals = 0) {
  if (!Number.isFinite(deg)) return '—';
  const { neg, d, m, s } = toDMS(deg, secDecimals);
  return `${neg ? '-' : ''}${d}°${pad2(m)}'${pad2(s, secDecimals)}"`;
}

/** Signed seconds, for misclosures: +12.3" */
export function formatSeconds(deg, decimals = 1) {
  if (!Number.isFinite(deg)) return '—';
  const sec = deg * 3600;
  const shown = Math.abs(sec).toFixed(decimals);
  // -0.04" shows as +0.0", not -0.0"
  const sign = sec < 0 && Number(shown) > 0 ? '-' : '+';
  if (Number(shown) >= 60) return sign + formatDMS(Math.abs(deg), decimals);
  return `${sign}${shown}"`;
}

const DUE = { 0: 'North', 90: 'East', 180: 'South', 270: 'West' };
// How each quadrant's bearing turns into an azimuth (the bearing is the angle off N or S).
const QUADRANT_RULE = { NE: 'bearing', SE: '180° − bearing', SW: '180° + bearing', NW: '360° − bearing' };

/**
 * Break an azimuth into its quadrant bearing, rounded to the seconds shown.
 * Returns { ns, ew, quadrant, angle, due, rule }: `angle` is the bearing angle
 * (0 to 90) in decimal degrees, `due` is 'North', 'East', 'South' or 'West' when
 * the direction lands exactly on one, else null, and `rule` is how the azimuth
 * comes from the bearing in that quadrant.
 */
export function bearingParts(az, secDecimals = 0) {
  if (!Number.isFinite(az)) return null;
  // Round first so 359°59'59.6" becomes north, not N 0°00'00" W
  const f = 3600 * 10 ** secDecimals;
  const a = norm360(Math.round(az * f) / f);
  let ns, ew, angle;
  if (a <= 90) { ns = 'N'; ew = 'E'; angle = a; }
  else if (a <= 180) { ns = 'S'; ew = 'E'; angle = 180 - a; }
  else if (a <= 270) { ns = 'S'; ew = 'W'; angle = a - 180; }
  else { ns = 'N'; ew = 'W'; angle = 360 - a; }
  const quadrant = ns + ew;
  return { ns, ew, quadrant, angle, azimuth: a, due: DUE[a] || null, rule: QUADRANT_RULE[quadrant] };
}

/** Azimuth to quadrant bearing: N 45°30'15" E */
export function formatBearing(az, secDecimals = 0) {
  const p = bearingParts(az, secDecimals);
  if (!p) return '—';
  return `${p.ns} ${formatDMS(p.angle, secDecimals)} ${p.ew}`;
}

/** Format as the job prefers: 'bearing' or 'azimuth'. */
export function formatDirection(az, mode = 'bearing', secDecimals = 0) {
  if (!Number.isFinite(az)) return '—';
  if (mode === 'azimuth') {
    const f = 3600 * 10 ** secDecimals;
    return formatDMS(norm360(Math.round(az * f) / f), secDecimals);
  }
  return formatBearing(az, secDecimals);
}

/** Decimal degrees to the DDD.MMSS calculator form: 45.3015 */
export function toDDMMSS(deg, secDecimals = 0) {
  if (!Number.isFinite(deg)) return '—';
  const { neg, d, m, s } = toDMS(deg, secDecimals);
  const secPart = secDecimals ? s.toFixed(secDecimals).padStart(3 + secDecimals, '0').replace('.', '') : String(Math.round(s)).padStart(2, '0');
  return `${neg ? '-' : ''}${d}.${String(m).padStart(2, '0')}${secPart}`;
}
