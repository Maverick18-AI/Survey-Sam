// State Plane Coordinate System of 1983 (SPCS 83): turns a phone or photo
// latitude/longitude into the northing and easting of a state plane zone, and back.
// Used to match a monument photo's GPS to the shot with the same spot in a CSV.
//
// Zone constants are from the PROJ "nad83" init file (NAD83, GRS80 ellipsoid,
// meters). Alaska zone 1 (oblique Mercator) is left out.
// Transverse Mercator uses the Kruger series (sub-millimeter inside a zone);
// Lambert conformal conic uses the two standard parallel form (Snyder, 1987).
// Phone GPS is WGS84; the 1 to 2 m difference from NAD83 is well under what a phone can resolve.

export const US_FT = 1200 / 3937;
export const INTL_FT = 0.3048;

/** Each zone: [code, name, 't', lat0, lon0, k, x0, y0] or [code, name, 'l', lat0, lon0, lat1, lat2, x0, y0]. Meters. */
const RAW = [
[101, "Alabama East", "t", 30.5, -85.8333333333, 0.99996, 200000, 0],
  [102, "Alabama West", "t", 30, -87.5, 0.9999333333333333, 600000, 0],
  [5010, "Alaska Zone 10", "l", 51, -176, 53.8333333333, 51.8333333333, 1000000, 0],
  [5002, "Alaska Zone 2", "t", 54, -142, 0.9999, 500000, 0],
  [5003, "Alaska Zone 3", "t", 54, -146, 0.9999, 500000, 0],
  [5004, "Alaska Zone 4", "t", 54, -150, 0.9999, 500000, 0],
  [5005, "Alaska Zone 5", "t", 54, -154, 0.9999, 500000, 0],
  [5006, "Alaska Zone 6", "t", 54, -158, 0.9999, 500000, 0],
  [5007, "Alaska Zone 7", "t", 54, -162, 0.9999, 500000, 0],
  [5008, "Alaska Zone 8", "t", 54, -166, 0.9999, 500000, 0],
  [5009, "Alaska Zone 9", "t", 54, -170, 0.9999, 500000, 0],
  [202, "Arizona Central", "t", 31, -111.9166666667, 0.9999, 213360, 0],
  [201, "Arizona East", "t", 31, -110.1666666667, 0.9999, 213360, 0],
  [203, "Arizona West", "t", 31, -113.75, 0.9999333333333333, 213360, 0],
  [301, "Arkansas North", "l", 34.3333333333, -92, 36.2333333333, 34.9333333333, 400000, 0],
  [302, "Arkansas South", "l", 32.6666666667, -92, 34.7666666667, 33.3, 400000, 400000],
  [401, "California I", "l", 39.3333333333, -122, 41.6666666667, 40, 2000000, 500000],
  [402, "California II", "l", 37.6666666667, -122, 39.8333333333, 38.3333333333, 2000000, 500000],
  [403, "California III", "l", 36.5, -120.5, 38.4333333333, 37.0666666667, 2000000, 500000],
  [404, "California IV", "l", 35.3333333333, -119, 37.25, 36, 2000000, 500000],
  [405, "California V", "l", 33.5, -118, 35.4666666667, 34.0333333333, 2000000, 500000],
  [406, "California VI", "l", 32.1666666667, -116.25, 33.8833333333, 32.7833333333, 2000000, 500000],
  [502, "Colorado Central", "l", 37.8333333333, -105.5, 39.75, 38.45, 914401.8289, 304800.6096],
  [501, "Colorado North", "l", 39.3333333333, -105.5, 40.7833333333, 39.7166666667, 914401.8289, 304800.6096],
  [503, "Colorado South", "l", 36.6666666667, -105.5, 38.4333333333, 37.2333333333, 914401.8289, 304800.6096],
  [600, "Connecticut", "l", 40.8333333333, -72.75, 41.8666666667, 41.2, 304800.6096, 152400.3048],
  [700, "Delaware", "t", 38, -75.4166666667, 0.999995, 200000, 0],
  [901, "Florida East", "t", 24.3333333333, -81, 0.9999411764705882, 200000, 0],
  [903, "Florida North", "l", 29, -84.5, 30.75, 29.5833333333, 600000, 0],
  [902, "Florida West", "t", 24.3333333333, -82, 0.9999411764705882, 200000, 0],
  [1001, "Georgia East", "t", 30, -82.1666666667, 0.9999, 200000, 0],
  [1002, "Georgia West", "t", 30, -84.1666666667, 0.9999, 700000, 0],
  [5101, "Hawaii 1", "t", 18.8333333333, -155.5, 0.9999666666666667, 500000, 0],
  [5102, "Hawaii 2", "t", 20.3333333333, -156.6666666667, 0.9999666666666667, 500000, 0],
  [5103, "Hawaii 3", "t", 21.1666666667, -158, 0.99999, 500000, 0],
  [5104, "Hawaii 4", "t", 21.8333333333, -159.5, 0.99999, 500000, 0],
  [5105, "Hawaii 5", "t", 21.6666666667, -160.1666666667, 1, 500000, 0],
  [1102, "Idaho Central", "t", 41.6666666667, -114, 0.9999473684210526, 500000, 0],
  [1101, "Idaho East", "t", 41.6666666667, -112.1666666667, 0.9999473684210526, 200000, 0],
  [1103, "Idaho West", "t", 41.6666666667, -115.75, 0.9999333333333333, 800000, 0],
  [1201, "Illinois East", "t", 36.6666666667, -88.3333333333, 0.999975, 300000, 0],
  [1202, "Illinois West", "t", 36.6666666667, -90.1666666667, 0.9999411764705882, 700000, 0],
  [1301, "Indiana East", "t", 37.5, -85.6666666667, 0.9999666666666667, 100000, 250000],
  [1302, "Indiana West", "t", 37.5, -87.0833333333, 0.9999666666666667, 900000, 250000],
  [1401, "Iowa North", "l", 41.5, -93.5, 43.2666666667, 42.0666666667, 1500000, 1000000],
  [1402, "Iowa South", "l", 40, -93.5, 41.7833333333, 40.6166666667, 500000, 0],
  [1501, "Kansas North", "l", 38.3333333333, -98, 39.7833333333, 38.7166666667, 400000, 0],
  [1502, "Kansas South", "l", 36.6666666667, -98.5, 38.5666666667, 37.2666666667, 400000, 400000],
  [1601, "Kentucky North", "l", 37.5, -84.25, 38.9666666667, 37.9666666667, 500000, 0],
  [1602, "Kentucky South", "l", 36.3333333333, -85.75, 37.9333333333, 36.7333333333, 500000, 500000],
  [1701, "Louisiana North", "l", 30.5, -92.5, 32.6666666667, 31.1666666667, 1000000, 0],
  [1703, "Louisiana Offshore", "l", 25.5, -91.3333333333, 27.8333333333, 26.1666666667, 1000000, 0],
  [1702, "Louisiana South", "l", 28.5, -91.3333333333, 30.7, 29.3, 1000000, 0],
  [1801, "Maine East", "t", 43.6666666667, -68.5, 0.9999, 300000, 0],
  [1802, "Maine West", "t", 42.8333333333, -70.1666666667, 0.9999666666666667, 900000, 0],
  [1900, "Maryland", "l", 37.6666666667, -77, 39.45, 38.3, 400000, 0],
  [2002, "Massachusetts Island", "l", 41, -70.5, 41.4833333333, 41.2833333333, 500000, 0],
  [2001, "Massachusetts Mainland", "l", 41, -71.5, 42.6833333333, 41.7166666667, 200000, 750000],
  [2112, "Michigan Central", "l", 43.3166666667, -84.3666666667, 45.7, 44.1833333333, 6000000, 0],
  [2111, "Michigan North", "l", 44.7833333333, -87, 47.0833333333, 45.4833333333, 8000000, 0],
  [2113, "Michigan South", "l", 41.5, -84.3666666667, 43.6666666667, 42.1, 4000000, 0],
  [2202, "Minnesota Central", "l", 45, -94.25, 47.05, 45.6166666667, 800000, 100000],
  [2201, "Minnesota North", "l", 46.5, -93.1, 48.6333333333, 47.0333333333, 800000, 100000],
  [2203, "Minnesota South", "l", 43, -94, 45.2166666667, 43.7833333333, 800000, 100000],
  [2301, "Mississippi East", "t", 29.5, -88.8333333333, 0.99995, 300000, 0],
  [2302, "Mississippi West", "t", 29.5, -90.3333333333, 0.99995, 700000, 0],
  [2402, "Missouri Central", "t", 35.8333333333, -92.5, 0.9999333333333333, 500000, 0],
  [2401, "Missouri East", "t", 35.8333333333, -90.5, 0.9999333333333333, 250000, 0],
  [2403, "Missouri West", "t", 36.1666666667, -94.5, 0.9999411764705882, 850000, 0],
  [2500, "Montana", "l", 44.25, -109.5, 49, 45, 600000, 0],
  [2600, "Nebraska", "l", 39.8333333333, -100, 43, 40, 500000, 0],
  [2702, "Nevada Central", "t", 34.75, -116.6666666667, 0.9999, 500000, 6000000],
  [2701, "Nevada East", "t", 34.75, -115.5833333333, 0.9999, 200000, 8000000],
  [2703, "Nevada West", "t", 34.75, -118.5833333333, 0.9999, 800000, 4000000],
  [2800, "New Hampshire", "t", 42.5, -71.6666666667, 0.9999666666666667, 300000, 0],
  [2900, "New Jersey", "t", 38.8333333333, -74.5, 0.9999, 150000, 0],
  [3002, "New Mexico Central", "t", 31, -106.25, 0.9999, 500000, 0],
  [3001, "New Mexico East", "t", 31, -104.3333333333, 0.9999090909090909, 165000, 0],
  [3003, "New Mexico West", "t", 31, -107.8333333333, 0.9999166666666667, 830000, 0],
  [3102, "New York Central", "t", 40, -76.5833333333, 0.9999375, 250000, 0],
  [3101, "New York East", "t", 38.8333333333, -74.5, 0.9999, 150000, 0],
  [3104, "New York Long Island", "l", 40.1666666667, -74, 41.0333333333, 40.6666666667, 300000, 0],
  [3103, "New York West", "t", 40, -78.5833333333, 0.9999375, 350000, 0],
  [3200, "North Carolina", "l", 33.75, -79, 36.1666666667, 34.3333333333, 609601.22, 0],
  [3301, "North Dakota North", "l", 47, -100.5, 48.7333333333, 47.4333333333, 600000, 0],
  [3302, "North Dakota South", "l", 45.6666666667, -100.5, 47.4833333333, 46.1833333333, 600000, 0],
  [3401, "Ohio North", "l", 39.6666666667, -82.5, 41.7, 40.4333333333, 600000, 0],
  [3402, "Ohio South", "l", 38, -82.5, 40.0333333333, 38.7333333333, 600000, 0],
  [3501, "Oklahoma North", "l", 35, -98, 36.7666666667, 35.5666666667, 600000, 0],
  [3502, "Oklahoma South", "l", 33.3333333333, -98, 35.2333333333, 33.9333333333, 600000, 0],
  [3601, "Oregon North", "l", 43.6666666667, -120.5, 46, 44.3333333333, 2500000, 0],
  [3602, "Oregon South", "l", 41.6666666667, -120.5, 44, 42.3333333333, 1500000, 0],
  [3701, "Pennsylvania North", "l", 40.1666666667, -77.75, 41.95, 40.8833333333, 600000, 0],
  [3702, "Pennsylvania South", "l", 39.3333333333, -77.75, 40.9666666667, 39.9333333333, 600000, 0],
  [5200, "Puerto Rico and Virgin Islands", "l", 17.8333333333, -66.4333333333, 18.4333333333, 18.0333333333, 200000, 200000],
  [3800, "Rhode Island", "t", 41.0833333333, -71.5, 0.99999375, 100000, 0],
  [3900, "South Carolina", "l", 31.8333333333, -81, 34.8333333333, 32.5, 609600, 0],
  [4001, "South Dakota North", "l", 43.8333333333, -100, 45.6833333333, 44.4166666667, 600000, 0],
  [4002, "South Dakota South", "l", 42.3333333333, -100.3333333333, 44.4, 42.8333333333, 600000, 0],
  [4100, "Tennessee", "l", 34.3333333333, -86, 36.4166666667, 35.25, 600000, 0],
  [4203, "Texas Central", "l", 29.6666666667, -100.3333333333, 31.8833333333, 30.1166666667, 700000, 3000000],
  [4201, "Texas North", "l", 34, -101.5, 36.1833333333, 34.65, 200000, 1000000],
  [4202, "Texas North Central", "l", 31.6666666667, -98.5, 33.9666666667, 32.1333333333, 600000, 2000000],
  [4205, "Texas South", "l", 25.6666666667, -98.5, 27.8333333333, 26.1666666667, 300000, 5000000],
  [4204, "Texas South Central", "l", 27.8333333333, -99, 30.2833333333, 28.3833333333, 600000, 4000000],
  [4302, "Utah Central", "l", 38.3333333333, -111.5, 40.65, 39.0166666667, 500000, 2000000],
  [4301, "Utah North", "l", 40.3333333333, -111.5, 41.7833333333, 40.7166666667, 500000, 1000000],
  [4303, "Utah South", "l", 36.6666666667, -111.5, 38.35, 37.2166666667, 500000, 3000000],
  [4400, "Vermont", "t", 42.5, -72.5, 0.9999642857142857, 500000, 0],
  [4501, "Virginia North", "l", 37.6666666667, -78.5, 39.2, 38.0333333333, 3500000, 2000000],
  [4502, "Virginia South", "l", 36.3333333333, -78.5, 37.9666666667, 36.7666666667, 3500000, 1000000],
  [4601, "Washington North", "l", 47, -120.8333333333, 48.7333333333, 47.5, 500000, 0],
  [4602, "Washington South", "l", 45.3333333333, -120.5, 47.3333333333, 45.8333333333, 500000, 0],
  [4701, "West Virginia North", "l", 38.5, -79.5, 40.25, 39, 600000, 0],
  [4702, "West Virginia South", "l", 37, -81, 38.8833333333, 37.4833333333, 600000, 0],
  [4802, "Wisconsin Central", "l", 43.8333333333, -90, 45.5, 44.25, 600000, 0],
  [4801, "Wisconsin North", "l", 45.1666666667, -90, 46.7666666667, 45.5666666667, 600000, 0],
  [4803, "Wisconsin South", "l", 42, -90, 44.0666666667, 42.7333333333, 600000, 0],
  [4901, "Wyoming East", "t", 40.5, -105.1666666667, 0.9999375, 200000, 0],
  [4902, "Wyoming East Central", "t", 40.5, -107.3333333333, 0.9999375, 400000, 100000],
  [4904, "Wyoming West", "t", 40.5, -110.0833333333, 0.9999375, 800000, 100000],
  [4903, "Wyoming West Central", "t", 40.5, -108.75, 0.9999375, 600000, 0],];

export const ZONES = RAW.map((r) => (r[2] === 't'
  ? { code: r[0], name: r[1], proj: 'tm', lat0: r[3], lon0: r[4], k0: r[5], x0: r[6], y0: r[7] }
  : { code: r[0], name: r[1], proj: 'lcc', lat0: r[3], lon0: r[4], lat1: r[5], lat2: r[6], x0: r[7], y0: r[8] }));

export const zoneByCode = (code) => ZONES.find((z) => z.code === Number(code));

/** How to read grid coordinates: meters, US survey feet or international feet. */
export const GRID_UNITS = { m: 'Meters', usft: 'US survey feet', ift: 'International feet' };
export const unitFactor = (u) => (u === 'usft' ? US_FT : u === 'ift' ? INTL_FT : 1);

// GRS80
const A = 6378137;
const F = 1 / 298.257222101;
const E2 = F * (2 - F);
const E = Math.sqrt(E2);
const D = Math.PI / 180;

// ---------- transverse Mercator (Kruger n-series, 6th order) ----------
const N = F / (2 - F);
const N2 = N * N, N3 = N2 * N, N4 = N3 * N, N5 = N4 * N, N6 = N5 * N;
const AA = (A / (1 + N)) * (1 + N2 / 4 + N4 / 64 + N6 / 256);
const ALPHA = [
  N / 2 - (2 / 3) * N2 + (5 / 16) * N3 + (41 / 180) * N4 - (127 / 288) * N5 + (7891 / 37800) * N6,
  (13 / 48) * N2 - (3 / 5) * N3 + (557 / 1440) * N4 + (281 / 630) * N5 - (1983433 / 1935360) * N6,
  (61 / 240) * N3 - (103 / 140) * N4 + (15061 / 26880) * N5 + (167603 / 181440) * N6,
  (49561 / 161280) * N4 - (179 / 168) * N5 + (6601661 / 7257600) * N6,
  (34729 / 80640) * N5 - (3418889 / 1995840) * N6,
  (212378941 / 319334400) * N6,
];
const BETA = [
  N / 2 - (2 / 3) * N2 + (37 / 96) * N3 - (1 / 360) * N4 - (81 / 512) * N5 + (96199 / 604800) * N6,
  (1 / 48) * N2 + (1 / 15) * N3 - (437 / 1440) * N4 + (46 / 105) * N5 - (1118711 / 3870720) * N6,
  (17 / 480) * N3 - (37 / 840) * N4 - (209 / 4480) * N5 + (5569 / 90720) * N6,
  (4397 / 161280) * N4 - (11 / 504) * N5 - (830251 / 7257600) * N6,
  (4583 / 161280) * N5 - (108847 / 3991680) * N6,
  (20648693 / 638668800) * N6,
];

/** Conformal latitude tangent from geodetic latitude (radians). */
function confTan(phi) {
  const t = Math.tan(phi);
  const s = Math.sinh(E * Math.atanh(E * t / Math.sqrt(1 + t * t)));
  return t * Math.sqrt(1 + s * s) - s * Math.sqrt(1 + t * t);
}
/** Geodetic latitude from conformal latitude tangent (Newton). */
function geoFromConfTan(tc) {
  let t = tc;
  for (let i = 0; i < 15; i++) {
    const s = Math.sinh(E * Math.atanh(E * t / Math.sqrt(1 + t * t)));
    const tci = t * Math.sqrt(1 + s * s) - s * Math.sqrt(1 + t * t);
    const dt = ((tc - tci) / Math.sqrt(1 + tci * tci)) * ((1 + (1 - E2) * t * t) / ((1 - E2) * Math.sqrt(1 + t * t)));
    t += dt;
    if (Math.abs(dt) < 1e-14) break;
  }
  return Math.atan(t);
}

function tmRaw(phi, dl) {
  const tc = confTan(phi);
  const xi1 = Math.atan2(tc, Math.cos(dl));
  const eta1 = Math.asinh(Math.sin(dl) / Math.sqrt(tc * tc + Math.cos(dl) ** 2));
  let xi = xi1, eta = eta1;
  for (let j = 1; j <= 6; j++) {
    xi += ALPHA[j - 1] * Math.sin(2 * j * xi1) * Math.cosh(2 * j * eta1);
    eta += ALPHA[j - 1] * Math.cos(2 * j * xi1) * Math.sinh(2 * j * eta1);
  }
  return { x: AA * eta, y: AA * xi };
}

function tmForward(z, lat, lon) {
  const p = tmRaw(lat * D, (lon - z.lon0) * D);
  const o = tmRaw(z.lat0 * D, 0);
  return { e: z.x0 + z.k0 * p.x, n: z.y0 + z.k0 * (p.y - o.y) };
}

function tmInverse(z, n, e) {
  const o = tmRaw(z.lat0 * D, 0);
  const xi = ((n - z.y0) / z.k0 + o.y) / AA;
  const eta = (e - z.x0) / z.k0 / AA;
  let xi1 = xi, eta1 = eta;
  for (let j = 1; j <= 6; j++) {
    xi1 -= BETA[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
    eta1 -= BETA[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
  }
  const tc = Math.sin(xi1) / Math.sqrt(Math.sinh(eta1) ** 2 + Math.cos(xi1) ** 2);
  const dl = Math.atan2(Math.sinh(eta1), Math.cos(xi1));
  return { lat: geoFromConfTan(tc) / D, lon: z.lon0 + dl / D };
}

// ---------- Lambert conformal conic, two standard parallels ----------
const mFn = (phi) => Math.cos(phi) / Math.sqrt(1 - E2 * Math.sin(phi) ** 2);
const tFn = (phi) => {
  const s = Math.sin(phi);
  return Math.tan(Math.PI / 4 - phi / 2) / ((1 - E * s) / (1 + E * s)) ** (E / 2);
};
function lccConsts(z) {
  if (z._c) return z._c;
  const p1 = z.lat1 * D, p2 = z.lat2 * D, p0 = z.lat0 * D;
  const m1 = mFn(p1), m2 = mFn(p2), t1 = tFn(p1), t2 = tFn(p2), t0 = tFn(p0);
  const n = Math.abs(p1 - p2) < 1e-12 ? Math.sin(p1) : (Math.log(m1) - Math.log(m2)) / (Math.log(t1) - Math.log(t2));
  const Fc = m1 / (n * t1 ** n);
  const r0 = A * Fc * t0 ** n;
  return (z._c = { n, Fc, r0 });
}
function lccForward(z, lat, lon) {
  const { n, Fc, r0 } = lccConsts(z);
  const r = A * Fc * tFn(lat * D) ** n;
  const th = n * (lon - z.lon0) * D;
  return { e: z.x0 + r * Math.sin(th), n: z.y0 + r0 - r * Math.cos(th) };
}
function lccInverse(z, nn, ee) {
  const { n, Fc, r0 } = lccConsts(z);
  const x = ee - z.x0, y = r0 - (nn - z.y0);
  const r = Math.sign(n) * Math.hypot(x, y);
  const th = Math.atan2(Math.sign(n) * x, Math.sign(n) * y);
  const t = (r / (A * Fc)) ** (1 / n);
  let phi = Math.PI / 2 - 2 * Math.atan(t);
  for (let i = 0; i < 15; i++) {
    const s = Math.sin(phi);
    const next = Math.PI / 2 - 2 * Math.atan(t * ((1 - E * s) / (1 + E * s)) ** (E / 2));
    if (Math.abs(next - phi) < 1e-14) { phi = next; break; }
    phi = next;
  }
  return { lat: phi / D, lon: z.lon0 + th / n / D };
}

/** Latitude/longitude (degrees) to { n, e } in the zone, in `units` ('m', 'usft' or 'ift'). */
export function toGrid(zone, lat, lon, units = 'm') {
  const z = typeof zone === 'object' ? zone : zoneByCode(zone);
  if (!z || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const g = z.proj === 'tm' ? tmForward(z, lat, lon) : lccForward(z, lat, lon);
  const f = unitFactor(units);
  return { n: g.n / f, e: g.e / f };
}

/** Grid { n, e } in `units` back to { lat, lon } in degrees. */
export function fromGrid(zone, n, e, units = 'm') {
  const z = typeof zone === 'object' ? zone : zoneByCode(zone);
  if (!z || !Number.isFinite(n) || !Number.isFinite(e)) return null;
  const f = unitFactor(units);
  return z.proj === 'tm' ? tmInverse(z, n * f, e * f) : lccInverse(z, n * f, e * f);
}
