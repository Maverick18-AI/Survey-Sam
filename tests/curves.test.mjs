// Route curves. Expected values are worked by hand in the comments, not copied from the app.
import test from 'node:test';
import assert from 'node:assert/strict';
import { horizontalCurve, verticalCurve, parseStation, formatStation, radiusFrom, CurveError } from '../js/curves.js';
import { curveReport, verticalCurveReport } from '../js/reports.js';
import { reportPDF } from '../js/sheet.js';

const close = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b}, got ${a}`);

test('stations read and write in feet and metric form', () => {
  assert.equal(parseStation('12+34.56'), 1234.56);
  assert.equal(parseStation('1234.56'), 1234.56);
  assert.equal(parseStation('-0+50'), -50);
  assert.equal(parseStation('1+234.567', 'm'), 1234.567);
  assert.ok(Number.isNaN(parseStation('12+345')));     // 345 is past the 100 ft station
  assert.ok(Number.isNaN(parseStation('abc')));
  assert.equal(formatStation(1234.56), '12+34.56');
  assert.equal(formatStation(5), '0+05.00');
  assert.equal(formatStation(1299.996), '13+00.00');     // rounding carries into the next station
  assert.equal(formatStation(-50), '-0+50.00');
  assert.equal(formatStation(1234.5674, 'm', 3), '1+234.567');
});

test('horizontal curve parts, Δ 30°, R 1000 ft', () => {
  // tan 15° = 0.2679492 -> T 267.949; L = 1000·π/6 = 523.599; LC = 2000·sin 15° = 517.638
  // E = 1000(1/cos 15° − 1) = 35.276; M = 1000(1 − cos 15°) = 34.074; Da = 18000/(1000π) = 5.72958°
  const c = horizontalCurve({ delta: '30', known: 'R', value: '1000', station: '10+00', stationAt: 'PI', interval: '100' });
  close(c.T, 267.949, 5e-4, 'T'); close(c.L, 523.599, 5e-4, 'L'); close(c.LC, 517.638, 5e-4, 'LC');
  close(c.E, 35.276, 5e-4, 'E'); close(c.M, 34.074, 5e-4, 'M'); close(c.Da, 5.72958, 1e-5, 'Da');
  // Dc: 2·asin(0.05) = 2 × 2.865984° = 5.731968°
  close(c.Dc, 5.731968, 1e-6, 'Dc');
  // PC = 1000 − 267.949 = 732.051; PT = PC + L = 1255.650, not PI + T = 1267.949
  close(c.stations.PC, 732.051, 5e-4); close(c.stations.PT, 1255.650, 5e-4);
  assert.deepEqual(c.stakes.map((s) => formatStation(s.sta)), ['7+32.05', '8+00.00', '9+00.00', '10+00.00', '11+00.00', '12+00.00', '12+55.65']);
  // 8+00: arc 67.949, δ = 67.949192/2000 rad = 0.0339746 rad = 1.946601°, chord 2000·sin δ = 67.936
  const s8 = c.stakes[1];
  close(s8.arc, 67.949, 5e-4); close(s8.defl, 1.946601, 1e-6); close(s8.chord, 67.936, 5e-4);
  // Full arc deflection is Δ/2, and the last chord from the PC is the long chord
  const pt = c.stakes.at(-1);
  close(pt.defl, 15, 1e-9); close(pt.chord, c.LC, 1e-9);
  // 100 ft of arc between stations: sub-chord 2000·sin(0.05 rad) = 99.958
  close(c.stakes[2].sub, 99.958, 5e-4);
});

test('radius from any curve part round-trips', () => {
  const c = horizontalCurve({ delta: '45 30 00', known: 'R', value: 850 });
  for (const k of ['T', 'L', 'LC', 'E', 'M', 'Da', 'Dc']) close(radiusFrom(k, c[k], c.delta), 850, 1e-8, k);
  // Chord degree 5° on a 100 ft chord: R = 50 / sin 2.5° = 1146.28
  close(horizontalCurve({ delta: 20, known: 'Dc', value: '5' }).R, 1146.28, 5e-3);
});

test('curve coordinates: right and left curves from the PI', () => {
  // PI at 5000,5000, back tangent due north, Δ 90°, R 100: PC 100 south of the PI, PT 100 east (right) or west (left)
  const r = horizontalCurve({ delta: 90, known: 'R', value: 100, piN: 5000, piE: 5000, backAz: 'N 0 E', station: '1+00', interval: '25' });
  close(r.coords.PC.n, 4900, 1e-9); close(r.coords.PC.e, 5000, 1e-9);
  close(r.coords.PT.n, 5000, 1e-9); close(r.coords.PT.e, 5100, 1e-9);
  close(r.coords.center.e, 5100, 1e-9); close(r.coords.center.n, 4900, 1e-9);
  const last = r.stakes.at(-1);
  close(last.n, 5000, 1e-9); close(last.e, 5100, 1e-9);
  // Every stake is R from the center
  for (const s of r.stakes) close(Math.hypot(s.n - r.coords.center.n, s.e - r.coords.center.e), 100, 1e-9);
  const l = horizontalCurve({ delta: 90, known: 'R', value: 100, dir: 'L', piN: 5000, piE: 5000, backAz: '0', station: '1+00' });
  close(l.coords.PT.e, 4900, 1e-9); close(l.stakes.at(-1).e, 4900, 1e-9);
});

test('horizontal curve input errors', () => {
  assert.throws(() => horizontalCurve({ delta: '', known: 'R', value: 100 }), CurveError);
  assert.throws(() => horizontalCurve({ delta: 180, known: 'R', value: 100 }), CurveError);
  assert.throws(() => horizontalCurve({ delta: 30, known: 'R', value: '-5' }), CurveError);
});

test('sag vertical curve, -2% to +3%, 400 ft, PVI 50+00 at 100.00', () => {
  // PVC 48+00 at 100 + 0.02·200 = 104.00; PVT 52+00 at 100 + 0.03·200 = 106.00
  // Low point x = 2·400/5 = 160 -> 49+60, elev 104 − 3.2 + 0.05·160²/800 = 102.40
  // K = 400/5 = 80; e = 5·400/800 = 2.5, so the curve is 102.50 at the PVI
  const v = verticalCurve({ g1: '-2', g2: '3', length: '400', pviSta: '50+00', pviElev: '100', interval: '50', at: '51+00' });
  close(v.pvc.sta, 4800, 1e-9); close(v.pvc.elev, 104, 1e-9); close(v.pvt.elev, 106, 1e-9);
  assert.equal(v.kind, 'sag'); assert.equal(v.turning.kind, 'low');
  close(v.turning.sta, 4960, 1e-9); close(v.turning.elev, 102.4, 1e-9);
  close(v.K, 80, 1e-12); close(v.middle, 2.5, 1e-12); close(v.rate, 1.25, 1e-12);
  const pvi = v.rows.find((r) => r.label === 'PVI');
  close(pvi.elev, 102.5, 1e-9); close(pvi.offset, 2.5, 1e-9);
  // 51+00: x = 300, 104 − 6 + 0.05·90000/800 = 103.625, grade −2 + 5·300/400 = 1.75%
  close(v.at.elev, 103.625, 1e-9); close(v.at.grade, 1.75, 1e-12);
  assert.deepEqual(v.rows.map((r) => r.label).filter(Boolean), ['PVC', 'Low', 'PVI', 'PVT']);
  assert.equal(v.rows.length, 10); // 48+00 to 52+00 every 50 plus the low point
});

test('crest curve high point and a curve with no turning point', () => {
  // +4% to -2%, 600: high point x = 4·600/6 = 400 past the PVC
  const v = verticalCurve({ g1: 4, g2: -2, length: 600, pviSta: '10+00', pviElev: 50 });
  assert.equal(v.turning.kind, 'high'); close(v.turning.sta, 700 + 400, 1e-9);
  // 50 − 12 + 0.04·400 − 0.06·400²/1200 = 46.0
  close(v.turning.elev, 46, 1e-9);
  assert.equal(verticalCurve({ g1: 1, g2: 3, length: 200, pviSta: '1+00', pviElev: 10 }).turning, null);
  assert.throws(() => verticalCurve({ g1: 1, g2: 3, length: 0, pviSta: '1+00', pviElev: 10 }), CurveError);
});

test('curve PDFs build on Letter and field book pages', () => {
  const j = { name: 'Test', units: 'ft', dirMode: 'bearing', secDecimals: 0, quick: true };
  const h = horizontalCurve({ delta: 30, known: 'R', value: 1000, station: '10+00', interval: 50, piN: 1000, piE: 1000, backAz: 'N 10 E' });
  const v = verticalCurve({ g1: -2, g2: 3, length: 400, pviSta: '50+00', pviElev: 100, interval: 50 });
  for (const narrow of [false, true]) {
    for (const doc of [curveReport(j, h, { narrow, name: 'C-1' }), verticalCurveReport(j, v, { narrow, name: 'VC-1' })]) {
      const bytes = reportPDF(doc, narrow ? 'fieldbook' : 'letter');
      assert.ok(bytes.length > 1000);
      assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), '%PDF-');
    }
  }
});

test('curve PDFs stay inside the page margins on every paper', async () => {
  const { layout, PAPERS } = await import('../js/sheet.js');
  const { textWidth } = await import('../js/pdf.js');
  const j = { name: 'Long job name for the margin check', client: '26-104', units: 'ft', dirMode: 'azimuth', secDecimals: 1, coordDecimals: 3 };
  const h = horizontalCurve({ delta: '72 15 30', known: 'Da', value: 6, station: '123+45.67', interval: 25, dir: 'L', piN: 512345.678, piE: 2123456.789, backAz: '212.1530' });
  const v = verticalCurve({ g1: 4.25, g2: -3.5, length: 800, pviSta: '123+50', pviElev: 1234.56, interval: 25, at: '120+00' });
  for (const [paper, P] of Object.entries(PAPERS)) {
    const fx0 = (P.page[0] - P.frame[0]) / 2;
    for (const doc of [curveReport(j, h, { narrow: paper !== 'letter', name: 'C-12' }), verticalCurveReport(j, v, { narrow: paper !== 'letter', name: 'VC-3' })]) {
      for (const pg of layout(doc, paper)) {
        for (const op of pg.ops) {
          if (op.t !== 'text') continue;
          const w = textWidth(op.s, op.size, op.bold);
          const left = op.align === 'right' ? op.x - w : op.align === 'center' ? op.x - w / 2 : op.x;
          const m = Math.min(P.inner, P.outer);
          assert.ok(left >= fx0 + m - 0.5 && left + w <= fx0 + P.frame[0] - m + 0.5, `${paper} ${doc.title}: "${op.s}" runs past the margin`);
        }
      }
    }
  }
});
