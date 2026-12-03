// Coordinate geometry. Points are { n, e } (northing, easting).
import { toRad, toDeg, norm360 } from './angles.js';

/** Inverse between two points: azimuth (deg), horizontal distance, and deltas. */
export function inverse(p1, p2) {
  const dN = p2.n - p1.n;
  const dE = p2.e - p1.e;
  const dist = Math.hypot(dN, dE);
  const az = dist === 0 ? NaN : norm360(toDeg(Math.atan2(dE, dN)));
  return { az, dist, dN, dE };
}

/** Point at an azimuth and distance from p. */
export function forward(p, az, dist) {
  const a = toRad(az);
  return { n: p.n + dist * Math.cos(a), e: p.e + dist * Math.sin(a) };
}

/** Latitude (north component) and departure (east component) of a course. */
export function latDep(az, dist) {
  const a = toRad(az);
  return { lat: dist * Math.cos(a), dep: dist * Math.sin(a) };
}

/**
 * Direction-direction intersection: the point where a line from p1 at az1
 * meets a line from p2 at az2. Returns null for parallel lines.
 */
export function intersectDirDir(p1, az1, p2, az2) {
  const a1 = toRad(az1), a2 = toRad(az2);
  const d1 = { n: Math.cos(a1), e: Math.sin(a1) };
  const d2 = { n: Math.cos(a2), e: Math.sin(a2) };
  const den = d1.n * d2.e - d1.e * d2.n;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((p2.n - p1.n) * d2.e - (p2.e - p1.e) * d2.n) / den;
  return { n: p1.n + t * d1.n, e: p1.e + t * d1.e };
}

/**
 * Distance-distance intersection (arc-arc). Returns 0, 1, or 2 points.
 * Each point is labelled by which side of the line p1 -> p2 it falls on.
 */
export function intersectDistDist(p1, r1, p2, r2) {
  const { dist: d, dN, dE } = inverse(p1, p2);
  if (d === 0 || d > r1 + r2 + 1e-9 || d < Math.abs(r1 - r2) - 1e-9) return [];
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, r1 * r1 - a * a));
  const mid = { n: p1.n + (a * dN) / d, e: p1.e + (a * dE) / d };
  if (h < 1e-9) return [{ ...mid, side: 'on line' }];
  return [
    { n: mid.n - (h * dE) / d, e: mid.e + (h * dN) / d, side: 'right' },
    { n: mid.n + (h * dE) / d, e: mid.e - (h * dN) / d, side: 'left' },
  ];
}

/**
 * Direction-distance intersection: line from p1 at az1 meets a circle of radius r2 around p2.
 * Returns 0, 1, or 2 points ordered by distance along the line from p1.
 */
export function intersectDirDist(p1, az1, p2, r2) {
  const a = toRad(az1);
  const u = { n: Math.cos(a), e: Math.sin(a) };
  const w = { n: p1.n - p2.n, e: p1.e - p2.e };
  const b = 2 * (u.n * w.n + u.e * w.e);
  const c = w.n * w.n + w.e * w.e - r2 * r2;
  const disc = b * b - 4 * c;
  if (disc < -1e-9) return [];
  const sq = Math.sqrt(Math.max(0, disc));
  const ts = disc < 1e-12 ? [-b / 2] : [(-b - sq) / 2, (-b + sq) / 2];
  return ts.map((t) => ({ n: p1.n + t * u.n, e: p1.e + t * u.e, along: t }));
}

/** Polygon area by the coordinate (shoelace) method. Always positive. */
export function polygonArea(points) {
  let s = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    s += a.e * b.n - b.e * a.n;
  }
  return Math.abs(s) / 2;
}

/** Angle turned clockwise at `at` from backsight point to foresight point. */
export function angleRight(back, at, fore) {
  return norm360(inverse(at, fore).az - inverse(at, back).az);
}
