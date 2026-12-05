// Number display with one consistent rounding rule.
//
// JavaScript's toFixed rounds the binary value, so 2.675.toFixed(2) gives "2.67"
// while 93.575.toFixed(2) gives "93.58". Survey sheets should round the number
// the crew typed, so this rounds the decimal value half away from zero
// (2.675 -> 2.68, -0.0025 -> -0.003) and never shows "-0.000".

/** Round to `d` decimals, half away from zero, and return the text. */
export function fixed(v, d = 3) {
  if (!Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  const s = a.toPrecision(15); // 15 significant digits drops binary noise: 2.675 -> "2.67500000000000"
  if (/e/i.test(s)) return v.toFixed(d);
  const r = Number(`${Math.round(Number(`${s}e${d}`))}e-${d}`);
  return (v < 0 && r > 0 ? '-' : '') + r.toFixed(d);
}

/** Same, with a + sign on positive values: +0.012, -0.004, +0.000 */
export function signed(v, d = 3) {
  if (!Number.isFinite(v)) return '—';
  const t = fixed(v, d);
  return t.startsWith('-') ? t : `+${t}`;
}
