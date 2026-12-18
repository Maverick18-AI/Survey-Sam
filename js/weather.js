// Temperature and air pressure for setting up a total station: the EDM needs
// them to correct measured distances (the atmospheric "ppm" correction).
// Pure math and parsing here; js/weather-view.js draws the screen.
import { fixed } from './num.js';

export const HPA_PER_INHG = 33.8638866667;
export const HPA_PER_MMHG = 1.33322387415;
const M_PER_FT = 0.3048;

export const cToF = (c) => (c * 9) / 5 + 32;
export const fToC = (f) => ((f - 32) * 5) / 9;

/** Pressure in hPa (same as mbar) from a value in 'hPa', 'inHg' or 'mmHg'. */
export function toHpa(v, unit) {
  if (unit === 'inHg') return v * HPA_PER_INHG;
  if (unit === 'mmHg') return v * HPA_PER_MMHG;
  return v;
}
/** Pressure in 'hPa', 'inHg' or 'mmHg' from hPa. */
export function fromHpa(hpa, unit) {
  if (unit === 'inHg') return hpa / HPA_PER_INHG;
  if (unit === 'mmHg') return hpa / HPA_PER_MMHG;
  return hpa;
}

/**
 * Weather apps and airports report sea-level pressure; the instrument wants the
 * actual (station) pressure where it stands. Standard-atmosphere reduction:
 * p = p0 · (1 − 0.0065·h / (T + 0.0065·h + 273.15))^5.257, h in meters, T in °C at the site.
 */
export function stationFromSeaLevel(mslHpa, elevM, tempC = 15) {
  const k = 0.0065 * elevM;
  return mslHpa * Math.pow(1 - k / (tempC + k + 273.15), 5.257);
}
export function seaLevelFromStation(stationHpa, elevM, tempC = 15) {
  const k = 0.0065 * elevM;
  return stationHpa / Math.pow(1 - k / (tempC + k + 273.15), 5.257);
}

/**
 * Atmospheric correction in ppm (mm per km), Leica's formula for its red-laser EDMs
 * (zero at 12 °C, 1013.25 hPa, 60 % humidity). Other makes use slightly different
 * constants, so the instrument's own figure can differ by a ppm or two.
 * Add the ppm to the measured distance: D = D' · (1 + ppm / 1e6).
 */
export function ppm(tempC, pressureHpa, rh = 60) {
  if (!Number.isFinite(tempC) || !Number.isFinite(pressureHpa)) return NaN;
  const h = Number.isFinite(rh) ? rh : 60;
  const a = 1 + tempC / 273.15;
  const x = (7.5 * tempC) / (237.3 + tempC) + 0.7857;
  return 286.338 - (0.29535 * pressureHpa) / a - ((4.126e-4 * h) / a) * Math.pow(10, x);
}

/** The free Open-Meteo lookup (no key) for current conditions at a spot. */
export const weatherUrl = (lat, lon) =>
  `https://api.open-meteo.com/v1/forecast?latitude=${fixed(lat, 4)}&longitude=${fixed(lon, 4)}`
  + '&current=temperature_2m,relative_humidity_2m,surface_pressure,pressure_msl&temperature_unit=celsius';

/**
 * A clean reading from an Open-Meteo reply:
 * { tempC, rh, stationHpa, mslHpa, elevM, time (ISO, UTC) }. Throws if the reply has no usable numbers.
 * surface_pressure is the model's pressure at ground level (elevM), which is what the instrument wants.
 */
export function parseWeather(json) {
  const c = json?.current || {};
  const tempC = Number(c.temperature_2m), stationHpa = Number(c.surface_pressure);
  if (!Number.isFinite(tempC) || !Number.isFinite(stationHpa) || stationHpa < 300 || stationHpa > 1100) {
    throw new Error('The weather service sent back no temperature or pressure.');
  }
  const rh = Number(c.relative_humidity_2m), mslHpa = Number(c.pressure_msl), elevM = Number(json.elevation);
  // Without a timezone the API answers in GMT, written with no offset.
  const t = c.time ? new Date(/Z|[+-]\d\d:?\d\d$/.test(c.time) ? c.time : `${c.time}Z`) : null;
  return {
    tempC,
    rh: Number.isFinite(rh) ? rh : null,
    stationHpa,
    mslHpa: Number.isFinite(mslHpa) ? mslHpa : null,
    elevM: Number.isFinite(elevM) ? elevM : null,
    time: t && !Number.isNaN(t.getTime()) ? t.toISOString() : new Date().toISOString(),
  };
}

/** Fetch current conditions for a location ({ lat, lon }). */
export async function fetchWeather(g, { fetchFn = globalThis.fetch, timeout = 15000 } = {}) {
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), timeout) : null;
  try {
    let res;
    try { res = await fetchFn(weatherUrl(g.lat, g.lon), ctl ? { signal: ctl.signal } : {}); }
    catch { throw new Error("Couldn't reach the weather service. The lookup needs a signal; you can still type the values in below."); }
    if (!res.ok) throw new Error(`The weather service answered with an error (${res.status}). Try again in a minute, or type the values in below.`);
    return parseWeather(await res.json());
  } finally { if (timer) clearTimeout(timer); }
}

/** Every unit an instrument might ask for, ready to show. */
export function readout(tempC, hpa) {
  return {
    f: fixed(cToF(tempC), 0), c: fixed(tempC, 1),
    inHg: fixed(fromHpa(hpa, 'inHg'), 2), mmHg: fixed(fromHpa(hpa, 'mmHg'), 1), hPa: fixed(hpa, 1),
  };
}

export const ftToM = (ft) => ft * M_PER_FT;
export const mToFt = (m) => m / M_PER_FT;
