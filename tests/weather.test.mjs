import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ppm, toHpa, fromHpa, cToF, fToC, stationFromSeaLevel, seaLevelFromStation, parseWeather, weatherUrl, fetchWeather, readout,
} from '../js/weather.js';

const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

test('unit conversions', () => {
  near(toHpa(29.92, 'inHg'), 1013.21, 0.01);
  near(toHpa(760, 'mmHg'), 1013.25, 0.01);
  near(fromHpa(1013.25, 'inHg'), 29.921, 0.001);
  assert.equal(toHpa(1000, 'hPa'), 1000);
  assert.equal(cToF(20), 68);
  near(fToC(32), 0, 1e-12);
});

test('PPM is zero at Leica reference conditions and moves the right way', () => {
  near(ppm(12, 1013.25, 60), 0, 1); // Leica's reference atmosphere
  assert.ok(ppm(30, 1013.25, 60) > ppm(12, 1013.25, 60), 'warmer air: positive ppm');
  assert.ok(ppm(12, 900, 60) > ppm(12, 1013.25, 60), 'lower pressure: positive ppm');
  // Rule of thumb: about 1 ppm per °C and about -0.3 ppm per hPa
  near(ppm(13, 1013.25, 60) - ppm(12, 1013.25, 60), 1.0, 0.1);
  near(ppm(12, 1014.25, 60) - ppm(12, 1013.25, 60), -0.28, 0.02);
  assert.ok(Number.isNaN(ppm(NaN, 1000)));
  assert.equal(ppm(20, 1000), ppm(20, 1000, 60), 'humidity defaults to 60 %');
});

test('sea-level and station pressure round trip', () => {
  // About 1 hPa per 8 m near sea level; ~1000 ft (305 m) knocks off ~36 hPa (1.07 inHg)
  near(1013.25 - stationFromSeaLevel(1013.25, 8, 15), 0.96, 0.05);
  near(1013.25 - stationFromSeaLevel(1013.25, 304.8, 15), 36, 1);
  near(seaLevelFromStation(stationFromSeaLevel(1020, 500, 5), 500, 5), 1020, 1e-9);
  assert.equal(stationFromSeaLevel(1000, 0), 1000);
});

const reply = {
  latitude: 40.0, longitude: -105.0, elevation: 1609,
  current: { time: '2026-12-18T20:45', temperature_2m: 4.2, relative_humidity_2m: 38, surface_pressure: 838.4, pressure_msl: 1016.9 },
};

test('reads an Open-Meteo reply', () => {
  assert.deepEqual(parseWeather(reply), { tempC: 4.2, rh: 38, stationHpa: 838.4, mslHpa: 1016.9, elevM: 1609, time: '2026-12-18T20:45:00.000Z' });
  assert.throws(() => parseWeather({ current: {} }), /no temperature or pressure/);
  assert.throws(() => parseWeather(null));
  assert.equal(parseWeather({ current: { temperature_2m: 1, surface_pressure: 1000 } }).rh, null);
});

test('lookup URL and fetch', async () => {
  assert.equal(weatherUrl(40.123456, -105.98765),
    'https://api.open-meteo.com/v1/forecast?latitude=40.1235&longitude=-105.9877&current=temperature_2m,relative_humidity_2m,surface_pressure,pressure_msl&temperature_unit=celsius');
  const w = await fetchWeather({ lat: 40, lon: -105 }, { fetchFn: async () => ({ ok: true, json: async () => reply }) });
  assert.equal(w.stationHpa, 838.4);
  await assert.rejects(fetchWeather({ lat: 1, lon: 1 }, { fetchFn: async () => { throw new TypeError('Failed to fetch'); } }), /needs a signal/);
  await assert.rejects(fetchWeather({ lat: 1, lon: 1 }, { fetchFn: async () => ({ ok: false, status: 429 }) }), /429/);
});

test('readout shows every instrument unit', () => {
  assert.deepEqual(readout(20, 1013.25), { f: '68', c: '20.0', inHg: '29.92', mmHg: '760.0', hPa: '1013.3' });
});
