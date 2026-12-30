#!/usr/bin/env python3
"""
Independent check of every calculation in Survey Sam.

This script does NOT reuse the app's code or formulas. It works each answer out
again in Python with 50-digit arithmetic (mpmath) or exact fractions, often by
a different textbook method, then runs the app's JavaScript on the same inputs
(through audit/run-js.mjs) and compares the two.

  pip install mpmath
  python3 audit/verify.py            # prints a summary, exits 1 on any mismatch
  python3 audit/verify.py --seed 7   # a different random batch

Independent methods used:
  angles     exact fractions for D-M-S, exact decimal rounding for display
  inverse    50-digit atan2 and sqrt
  intersect  law of sines / law of cosines / perpendicular foot, not the app's algebra
  area       double meridian distance (DMD) method, not the app's shoelace
  traverse   deflection angles summed from the start, not chained course by course
  least sq.  Gauss-Newton with a finite-difference Jacobian at 50 digits and an LU solve,
             with angles modeled as interior/turned angles directly, not the app's
             analytic partials and Cholesky
  leveling   exact fractions, rise-and-fall cross check, FGCS 1984 loop constants
  sewer      exact fractions for feet, inches and eighths
  stadia     inclined sight as slope distance K*s*cos(a) + C, then resolved by cos/sin,
             not the app's cos^2 / sin(2a) forms; level sight balance by exact fractions
  grade      exact fractions: design by proportion along each profile leg, cut/fill
             as rod minus grade rod, stations rebuilt from whole hundredths
  offsets    each point turned 90 degrees off the line by azimuth and distance at 50 digits,
             not the app's unit vectors; elevations by exact fractions
  curves     horizontal: tangent lines intersected and every stake placed on the circle
             about its center at 50 digits, then measured back by inverse (atan2/sqrt);
             vertical: the curve as a quadratic Bezier on PVC-PVI-PVT in exact fractions
"""
import json
import random
import subprocess
import sys
from decimal import Decimal, ROUND_HALF_UP
from fractions import Fraction as F
from pathlib import Path

from mpmath import mp, mpf, atan2, sqrt, cos, sin, acos, pi, degrees, radians

mp.dps = 50
HERE = Path(__file__).resolve().parent

seed = 2026
if '--seed' in sys.argv:
    seed = int(sys.argv[sys.argv.index('--seed') + 1])
rng = random.Random(seed)

# ---------------------------------------------------------------- plumbing
results = {}   # section -> [passed, failed, [messages]]


def record(section, ok, msg=''):
    r = results.setdefault(section, [0, 0, []])
    if ok:
        r[0] += 1
    else:
        r[1] += 1
        if len(r[2]) < 15:
            r[2].append(msg)


def run_js(cases):
    p = subprocess.run(['node', str(HERE / 'run-js.mjs')], input=json.dumps(cases),
                       capture_output=True, text=True, check=True)
    return json.loads(p.stdout)


def val(x):
    if isinstance(x, dict) and 'nonfinite' in x:
        return float(x['nonfinite'])
    return x


def isnan(x):
    x = val(x)
    return x is None or (isinstance(x, float) and x != x)


def near(a, b, tol):
    a = val(a)
    if a is None or isinstance(a, dict):
        return False
    return abs(mpf(a) - mpf(b)) <= tol


def angdiff(a, b):
    """Smallest difference between two directions, degrees."""
    d = (mpf(val(a)) - mpf(b)) % 360
    return min(d, 360 - d)


def wrap360(x):
    x = mpf(x) % 360
    return x


SEC = mpf(1) / 3600

# ---------------------------------------------------------------- angles

def exact_dms(d, m, s):
    return F(d) + F(m, 60) + F(s) / 3600


def dms_strings(d, m, s_str):
    """Every way a surveyor can type the same angle."""
    s_int, _, s_dec = s_str.partition('.')
    return [
        f'{d}.{m:02d}{int(s_int):02d}{s_dec}',
        f'{d} {m} {s_str}',
        f'{d}-{m}-{s_str}',
        f'{d}°{m}\'{s_str}"',
        f'{d}d{m}m{s_str}s',
        f'{d}:{m:02d}:{s_str}',
        f'  {d}° {m}\' {s_str}"  ',
    ]


def fmt_dms_exact(deg, dec):
    """Round |deg| to `dec` decimals of a second, half up, using the exact binary value."""
    neg = deg < 0
    q = Decimal(abs(deg)) * 3600
    unit = Decimal(1).scaleb(-dec)
    tot = q.quantize(unit, rounding=ROUND_HALF_UP)
    tie_gap = abs((q / unit) % 1 - Decimal('0.5'))
    total_units = int(tot / unit)
    per_sec = 10 ** dec
    d, rem = divmod(total_units, 3600 * per_sec)
    m, s_units = divmod(rem, 60 * per_sec)
    if dec:
        s = f'{s_units // per_sec:02d}.{s_units % per_sec:0{dec}d}'
    else:
        s = f'{s_units:02d}'
    zero = total_units == 0
    return (('-' if neg and not zero else '') + f'{d}°{m:02d}\'{s}"'), tie_gap, (d, m, s_units, per_sec, neg and not zero)


def fmt_bearing_exact(az, dec):
    q = Decimal(az) * 3600
    unit = Decimal(1).scaleb(-dec)
    per = 10 ** dec
    t = int((q.quantize(unit, rounding=ROUND_HALF_UP)) / unit) % (360 * 3600 * per)
    Q = 90 * 3600 * per
    if t <= Q:
        ns, ew, a = 'N', 'E', t
    elif t <= 2 * Q:
        ns, ew, a = 'S', 'E', 2 * Q - t
    elif t <= 3 * Q:
        ns, ew, a = 'S', 'W', t - 2 * Q
    else:
        ns, ew, a = 'N', 'W', 4 * Q - t
    d, rem = divmod(a, 3600 * per)
    m, su = divmod(rem, 60 * per)
    s = f'{su // per:02d}.{su % per:0{dec}d}' if dec else f'{su:02d}'
    return f'{ns} {d}°{m:02d}\'{s}" {ew}'


def fmt_az_exact(az, dec):
    q = Decimal(az) * 3600
    unit = Decimal(1).scaleb(-dec)
    per = 10 ** dec
    t = int((q.quantize(unit, rounding=ROUND_HALF_UP)) / unit) % (360 * 3600 * per)
    d, rem = divmod(t, 3600 * per)
    m, su = divmod(rem, 60 * per)
    s = f'{su // per:02d}.{su % per:0{dec}d}' if dec else f'{su:02d}'
    return f'{d}°{m:02d}\'{s}"'


def check_angles():
    sec = 'Angles: typed D-M-S, bearings, display'
    cases, expect = [], []
    for _ in range(400):
        d, m = rng.randint(0, 359), rng.randint(0, 59)
        sd = rng.choice([0, 0, 1, 2])
        s_units = rng.randint(0, 60 * 10 ** sd - 1)
        s_str = f'{s_units // 10 ** sd}' + (f'.{s_units % 10 ** sd:0{sd}d}' if sd else '')
        want = exact_dms(d, m, F(s_units, 10 ** sd))
        for txt in dms_strings(d, m, s_str):
            cases.append({'fn': 'angles.parseAngle', 'args': [txt]})
            expect.append((txt, want))
    # fixed hand-worked forms
    hand = [('45.3', F(91, 2)), ('45.30', F(91, 2)), ('45.0030', 45 + F(30, 3600)), ('0.0001', F(1, 3600)),
            ('359.5959', 359 + F(59, 60) + F(59, 3600)), ('45.5d', F(91, 2)), ('45.5°', F(91, 2)),
            ('-12.0030', -(12 + F(30, 3600))), ('90', F(90)), ('45 30', F(91, 2)), ('45 30.5', 45 + F(305, 600))]
    for txt, w in hand:
        cases.append({'fn': 'angles.parseAngle', 'args': [txt]})
        expect.append((txt, w))
    bad = ['45.6015', '45.5960', '45 60 00', '45 30 60', 'abc', '', '45.30.15', '1e2', '45 30.5 10', '12°60\'']
    for txt in bad:
        cases.append({'fn': 'angles.parseAngle', 'args': [txt]})
        expect.append((txt, None))
    res = run_js(cases)
    for (txt, want), r in zip(expect, res):
        got = r.get('ok')
        if want is None:
            record(sec, isnan(got), f'parseAngle({txt!r}) should be rejected, got {got}')
        else:
            record(sec, near(got, mpf(want.numerator) / want.denominator, mpf('1e-11')),
                   f'parseAngle({txt!r}) = {got}, exact {float(want)}')

    # bearings -> azimuth, all quadrants, mixed spacing and case
    cases, expect = [], []
    for _ in range(400):
        a_units = rng.randint(0, 90 * 3600)
        d, rem = divmod(a_units, 3600)
        m, s = divmod(rem, 60)
        ang = F(a_units, 3600)
        ns, ew = rng.choice('NS'), rng.choice('EW')
        az = {('N', 'E'): ang, ('S', 'E'): 180 - ang, ('S', 'W'): 180 + ang, ('N', 'W'): (360 - ang) % 360}[(ns, ew)]
        txt = rng.choice([f'{ns}{d}.{m:02d}{s:02d}{ew}', f'{ns} {d} {m} {s} {ew}', f'{ns.lower()} {d}-{m}-{s} {ew.lower()}',
                          f'{ns} {d}°{m:02d}\'{s:02d}" {ew}'])
        cases.append({'fn': 'angles.parseDirection', 'args': [txt]})
        expect.append((txt, az))
        # an azimuth typed directly
        az2_units = rng.randint(0, 360 * 3600 - 1)
        d2, r2 = divmod(az2_units, 3600)
        cases.append({'fn': 'angles.parseDirection', 'args': [f'{d2}.{r2 // 60:02d}{r2 % 60:02d}']})
        expect.append((f'{d2}.{r2 // 60:02d}{r2 % 60:02d}', F(az2_units, 3600)))
    for txt in ['N 95 E', 'N -5 E', 'E 45 N', '361', 'S 90.0001 W']:
        cases.append({'fn': 'angles.parseDirection', 'args': [txt]})
        expect.append((txt, None))
    res = run_js(cases)
    for (txt, want), r in zip(expect, res):
        got = r.get('ok')
        if want is None:
            record(sec, isnan(got), f'parseDirection({txt!r}) should be rejected, got {got}')
        else:
            record(sec, near(got, mpf(want.numerator) / want.denominator, mpf('1e-11')),
                   f'parseDirection({txt!r}) = {got}, exact {float(want)}')

    # display: DMS, bearing, azimuth, DDD.MMSS at 0, 1 and 2 decimals of a second
    cases, meta = [], []
    vals = [rng.uniform(0, 360) for _ in range(500)] + [rng.uniform(-400, 0) for _ in range(100)]
    vals += [0.0, 90.0, 180.0, 270.0, 359.99999, 359.999999, 29.99999, 89.99999, -1e-7, 1e-13, 359.9998611, 45.5041666]
    for v in vals:
        for dec in (0, 1, 2):
            cases.append({'fn': 'angles.formatDMS', 'args': [v, dec]})
            meta.append(('dms', v, dec))
            if v >= 0:
                cases.append({'fn': 'angles.formatBearing', 'args': [v, dec]})
                meta.append(('brg', v, dec))
                cases.append({'fn': 'angles.formatDirection', 'args': [v, 'azimuth', dec]})
                meta.append(('az', v, dec))
            cases.append({'fn': 'angles.toDDMMSS', 'args': [v, dec]})
            meta.append(('ddmmss', v, dec))
    res = run_js(cases)
    for (kind, v, dec), r in zip(meta, res):
        got = r.get('ok')
        want, gap, parts = fmt_dms_exact(v, dec)
        if gap < Decimal('1e-6'):
            continue  # a true half-unit tie; either rounding is defensible
        if kind == 'dms':
            record(sec, got == want, f'formatDMS({v!r}, {dec}) = {got}, want {want}')
        elif kind == 'brg':
            w = fmt_bearing_exact(v, dec)
            record(sec, got == w, f'formatBearing({v!r}, {dec}) = {got}, want {w}')
        elif kind == 'az':
            w = fmt_az_exact(v, dec)
            record(sec, got == w, f'formatDirection({v!r}, azimuth, {dec}) = {got}, want {w}')
        else:
            d, m, su, per, neg = parts
            s = f'{su // per:02d}' + (f'{su % per:0{dec}d}' if dec else '')
            w = ('-' if neg else '') + f'{d}.{m:02d}{s}'
            record(sec, got == w, f'toDDMMSS({v!r}, {dec}) = {got}, want {w}')

    # signed seconds for misclosures
    cases, meta = [], []
    for v in [rng.uniform(-90, 90) / 3600 for _ in range(200)] + [-0.04 / 3600, 0.04 / 3600, 0.0, -75 / 3600, 3725.25 / 3600]:
        cases.append({'fn': 'angles.formatSeconds', 'args': [v, 1]})
        meta.append(v)
    res = run_js(cases)
    for v, r in zip(meta, res):
        got = r.get('ok')
        secs = Decimal(v) * 3600
        tenths = int((abs(secs) * 10).quantize(Decimal(1), rounding=ROUND_HALF_UP))
        sign = '-' if secs < 0 and tenths else '+'
        if tenths < 600:
            w = f'{sign}{tenths // 10}.{tenths % 10}"'
        else:
            dd, rem = divmod(tenths, 36000)
            mm, ss = divmod(rem, 600)
            w = f'{sign}{dd}°{mm:02d}\'{ss // 10:02d}.{ss % 10}"'
        record(sec, got == w, f'formatSeconds({v * 3600:.4f}") = {got}, want {w}')

    # norm360 / norm180
    cases, meta = [], []
    for _ in range(200):
        v = rng.uniform(-2000, 2000)
        cases += [{'fn': 'angles.norm360', 'args': [v]}, {'fn': 'angles.norm180', 'args': [v]}]
        meta.append(v)
    res = run_js(cases)
    for i, v in enumerate(meta):
        a, b = val(res[2 * i]['ok']), val(res[2 * i + 1]['ok'])
        w = wrap360(v)
        record(sec, 0 <= a < 360 and angdiff(a, w) < 1e-9, f'norm360({v}) = {a}')
        w2 = w - 360 if w > 180 else w
        record(sec, -180 < b <= 180 and abs(mpf(b) - w2) < 1e-9, f'norm180({v}) = {b}')


# ---------------------------------------------------------------- COGO

def mp_az(dn, de):
    return wrap360(degrees(atan2(mpf(de), mpf(dn))))


def mp_forward(p, az, dist):
    a = radians(mpf(az))
    return (mpf(p[0]) + dist * cos(a), mpf(p[1]) + dist * sin(a))


def rpt():
    return (round(rng.uniform(-5e5, 5e5), 3), round(rng.uniform(-5e5, 5e5), 3))


def check_cogo():
    sec = 'COGO: inverse, forward, intersections, area'
    cases, meta = [], []
    for _ in range(300):
        a, b = rpt(), (None, None)
        b = (round(a[0] + rng.uniform(-3000, 3000), 3), round(a[1] + rng.uniform(-3000, 3000), 3))
        cases.append({'fn': 'cogo.inverse', 'args': [{'n': a[0], 'e': a[1]}, {'n': b[0], 'e': b[1]}]})
        meta.append(('inv', a, b))
        az, dist = rng.uniform(0, 360), rng.uniform(0.01, 5000)
        cases.append({'fn': 'cogo.forward', 'args': [{'n': a[0], 'e': a[1]}, az, dist]})
        meta.append(('fwd', a, (az, dist)))
    # quadrant boundaries: due N, E, S, W and identical points
    for dn, de, want in [(100, 0, 0), (0, 100, 90), (-100, 0, 180), (0, -100, 270), (1e-9, -100, 270)]:
        cases.append({'fn': 'cogo.inverse', 'args': [{'n': 0, 'e': 0}, {'n': dn, 'e': de}]})
        meta.append(('invfix', (0, 0), (dn, de, want)))
    res = run_js(cases)
    for (kind, a, b), r in zip(meta, res):
        o = r['ok']
        if kind == 'inv':
            dn, de = mpf(b[0]) - mpf(a[0]), mpf(b[1]) - mpf(a[1])
            record(sec, angdiff(o['az'], mp_az(dn, de)) < mpf('1e-9') and near(o['dist'], sqrt(dn * dn + de * de), mpf('1e-8')),
                   f'inverse {a}->{b}: az {o["az"]} dist {o["dist"]}')
        elif kind == 'invfix':
            record(sec, angdiff(o['az'], b[2]) < 1e-9 and 0 <= val(o['az']) < 360, f'inverse due {b}: az {o["az"]}')
        else:
            n, e = mp_forward(a, b[0], b[1])
            record(sec, near(o['n'], n, mpf('1e-7')) and near(o['e'], e, mpf('1e-7')), f'forward {a} {b}: {o}')

    # direction-direction: law of sines in triangle A-B-P
    cases, meta = [], []
    for _ in range(300):
        A = rpt()
        B = (A[0] + rng.uniform(-2000, 2000), A[1] + rng.uniform(-2000, 2000))
        P = (A[0] + rng.uniform(-2000, 2000), A[1] + rng.uniform(-2000, 2000))
        az1 = float(mp_az(P[0] - A[0], P[1] - A[1]))
        az2 = float(mp_az(P[0] - B[0], P[1] - B[1]))
        if angdiff(az1, az2) < 2 or angdiff(az1, az2 + 180) < 2:
            continue
        cases.append({'fn': 'cogo.intersectDirDir', 'args': [{'n': A[0], 'e': A[1]}, az1, {'n': B[0], 'e': B[1]}, az2]})
        meta.append((A, az1, B, az2))
    res = run_js(cases)
    for (A, az1, B, az2), r in zip(meta, res):
        o = r['ok']
        azAB = mp_az(B[0] - A[0], B[1] - A[1])
        dAB = sqrt((mpf(B[0]) - A[0]) ** 2 + (mpf(B[1]) - A[1]) ** 2)
        # Sine rule with the unsigned interior angles of triangle A-B-P
        iA = abs(((mpf(az1) - azAB + 180) % 360) - 180)
        iB = abs(((mpf(az2) - azAB) % 360) - 180)
        iP = 180 - iA - iB   # zero or less: the lines meet behind A or B, checked by the on-line test only
        if o is None:
            record(sec, False, f'dir-dir returned no point for {A},{az1},{B},{az2}')
            continue
        # Independent test: the returned point must lie on both lines (cross product = 0)
        def off(Pt, base, az):
            a = radians(mpf(az))
            return (mpf(Pt['n']) - base[0]) * sin(a) - (mpf(Pt['e']) - base[1]) * cos(a)
        ok_on_lines = abs(off(o, A, az1)) < 1e-6 and abs(off(o, B, az2)) < 1e-6
        if iP > 0:
            dist = dAB * sin(radians(iB)) / sin(radians(iP))
            Pn, Pe = mp_forward(A, az1, dist)
            ok_on_lines = ok_on_lines and near(o['n'], Pn, mpf('1e-5')) and near(o['e'], Pe, mpf('1e-5'))
        record(sec, ok_on_lines, f'dir-dir {A},{az1},{B},{az2}: {o}')

    # distance-distance: law of cosines, right = clockwise from A->B
    cases, meta = [], []
    for _ in range(300):
        A = rpt()
        B = (A[0] + rng.uniform(-2000, 2000), A[1] + rng.uniform(-2000, 2000))
        d = float(sqrt((mpf(B[0]) - A[0]) ** 2 + (mpf(B[1]) - A[1]) ** 2))
        r1 = rng.uniform(0.3, 1.2) * d
        r2 = rng.uniform(0.3, 1.2) * d
        cases.append({'fn': 'cogo.intersectDistDist', 'args': [{'n': A[0], 'e': A[1]}, r1, {'n': B[0], 'e': B[1]}, r2]})
        meta.append((A, r1, B, r2))
    res = run_js(cases)
    for (A, r1, B, r2), r in zip(meta, res):
        o = r['ok']
        d = sqrt((mpf(B[0]) - A[0]) ** 2 + (mpf(B[1]) - A[1]) ** 2)
        c = (mpf(r1) ** 2 + d ** 2 - mpf(r2) ** 2) / (2 * r1 * d)
        if abs(c) > 1:
            record(sec, len(o) == 0, f'dist-dist should have no solution: {A},{r1},{B},{r2} -> {o}')
            continue
        azAB = mp_az(B[0] - A[0], B[1] - A[1])
        ang = degrees(acos(c))
        R = mp_forward(A, azAB + ang, r1)
        L = mp_forward(A, azAB - ang, r1)
        got = {p['side']: p for p in o}
        ok = len(o) == 2 and near(got['right']['n'], R[0], mpf('1e-5')) and near(got['right']['e'], R[1], mpf('1e-5')) \
            and near(got['left']['n'], L[0], mpf('1e-5')) and near(got['left']['e'], L[1], mpf('1e-5'))
        record(sec, ok, f'dist-dist {A},{r1},{B},{r2}: {o}')

    # direction-distance: foot of the perpendicular from B
    cases, meta = [], []
    for _ in range(300):
        A = rpt()
        B = (A[0] + rng.uniform(-2000, 2000), A[1] + rng.uniform(-2000, 2000))
        az = rng.uniform(0, 360)
        r2 = rng.uniform(10, 3000)
        cases.append({'fn': 'cogo.intersectDirDist', 'args': [{'n': A[0], 'e': A[1]}, az, {'n': B[0], 'e': B[1]}, r2]})
        meta.append((A, az, B, r2))
    res = run_js(cases)
    for (A, az, B, r2), r in zip(meta, res):
        o = r['ok']
        a = radians(mpf(az))
        u = (cos(a), sin(a))
        w = (mpf(B[0]) - A[0], mpf(B[1]) - A[1])
        t0 = w[0] * u[0] + w[1] * u[1]
        perp2 = (w[0] - t0 * u[0]) ** 2 + (w[1] - t0 * u[1]) ** 2
        h2 = mpf(r2) ** 2 - perp2
        if h2 < -1e-6:
            record(sec, len(o) == 0, f'dir-dist should miss: {A},{az},{B},{r2} -> {o}')
            continue
        h = sqrt(max(h2, 0))
        ts = [t0 - h, t0 + h]
        ok = len(o) == 2 and all(near(p['along'], t, mpf('1e-5')) and near(p['n'], A[0] + t * u[0], mpf('1e-5'))
                                 and near(p['e'], A[1] + t * u[1], mpf('1e-5')) for p, t in zip(o, ts))
        record(sec, ok, f'dir-dist {A},{az},{B},{r2}: {o}')

    # area: double meridian distances
    cases, meta = [], []
    for _ in range(200):
        pts = star_polygon(rng.randint(3, 14))
        cases.append({'fn': 'cogo.polygonArea', 'args': [[{'n': p[0], 'e': p[1]} for p in pts]]})
        meta.append(pts)
    res = run_js(cases)
    for pts, r in zip(meta, res):
        want = dmd_area(pts)
        record(sec, near(r['ok'], want, mpf('1e-6') * max(1, want)), f'area {pts}: {r["ok"]} vs DMD {want}')

    # angle right at a station
    cases, meta = [], []
    for _ in range(200):
        at = rpt()
        b = (at[0] + rng.uniform(-900, 900), at[1] + rng.uniform(-900, 900))
        f = (at[0] + rng.uniform(-900, 900), at[1] + rng.uniform(-900, 900))
        cases.append({'fn': 'cogo.angleRight', 'args': [{'n': b[0], 'e': b[1]}, {'n': at[0], 'e': at[1]}, {'n': f[0], 'e': f[1]}]})
        meta.append((b, at, f))
    res = run_js(cases)
    for (b, at, f), r in zip(meta, res):
        want = wrap360(mp_az(f[0] - at[0], f[1] - at[1]) - mp_az(b[0] - at[0], b[1] - at[1]))
        record(sec, angdiff(r['ok'], want) < 1e-9, f'angleRight {b},{at},{f}: {r["ok"]} vs {want}')


def star_polygon(n, cx=None, cy=None):
    cx = rng.uniform(-1e5, 1e5) if cx is None else cx
    cy = rng.uniform(-1e5, 1e5) if cy is None else cy
    angs = sorted(rng.uniform(0, 360) for _ in range(n))
    # keep vertices apart so no two coincide
    angs = [i * 360 / n + rng.uniform(-0.3, 0.3) * 360 / n for i in range(n)]
    return [(round(cx + r * float(cos(radians(a))), 3), round(cy + r * float(sin(radians(a))), 3))
            for a, r in ((a, rng.uniform(100, 1500)) for a in angs)]


def dmd_area(pts):
    """Area by double meridian distances (the textbook DMD method)."""
    n = len(pts)
    lats = [mpf(pts[(i + 1) % n][0]) - pts[i][0] for i in range(n)]
    deps = [mpf(pts[(i + 1) % n][1]) - pts[i][1] for i in range(n)]
    dmd, total = None, mpf(0)
    for i in range(n):
        dmd = deps[0] if i == 0 else dmd + deps[i - 1] + deps[i]
        total += dmd * lats[i]
    return abs(total) / 2


# ---------------------------------------------------------------- traverse

def ang_text(deg):
    """Type an angle the way a crew would: D M S.s (tenths of a second)."""
    neg = deg < 0
    t = int((Decimal(str(abs(float(deg)))) * 36000).quantize(Decimal(1), rounding=ROUND_HALF_UP))
    d, rem = divmod(t, 36000)
    m, s = divmod(rem, 600)
    return ('-' if neg else '') + f'{d} {m} {s // 10}.{s % 10}', (-1 if neg else 1) * mpf(t) / 36000


def poly_truth(n, cw):
    pts = star_polygon(n)
    if cw:
        pts = pts[::-1]   # star_polygon goes counterclockwise in N-E (math) sense?
    return pts


def orientation_cw(pts):
    """True when the loop runs clockwise on a map (north up, east right)."""
    s = sum(mpf(pts[i][1]) * pts[(i + 1) % len(pts)][0] - mpf(pts[(i + 1) % len(pts)][1]) * pts[i][0] for i in range(len(pts)))
    return s < 0


def oracle_traverse(start, courses_az, dists, end, adjust=True):
    """Compass rule from first principles. Returns coordinates, errors, area by DMD."""
    lats = [d * cos(radians(a)) for a, d in zip(courses_az, dists)]
    deps = [d * sin(radians(a)) for a, d in zip(courses_az, dists)]
    P = sum(dists)
    errN = mpf(start[0]) + sum(lats) - end[0]
    errE = mpf(start[1]) + sum(deps) - end[1]
    lin = sqrt(errN ** 2 + errE ** 2)
    coords, n_, e_ = [], mpf(start[0]), mpf(start[1])
    adj_lats, adj_deps = [], []
    for la, de, d in zip(lats, deps, dists):
        al = la - errN * d / P if adjust else la
        ad = de - errE * d / P if adjust else de
        adj_lats.append(al)
        adj_deps.append(ad)
        n_ += al
        e_ += ad
        coords.append((n_, e_))
    # area by DMD on the adjusted courses
    dmd, total = None, mpf(0)
    for i in range(len(adj_lats)):
        dmd = adj_deps[0] if i == 0 else dmd + adj_deps[i - 1] + adj_deps[i]
        total += dmd * adj_lats[i]
    return dict(errN=errN, errE=errE, linear=lin, precision=P / lin if lin else None, coords=coords,
                area=abs(total) / 2, perimeter=P)


def compare_traverse(sec, label, o, orc, azs, loop=True, area=True):
    ok = True
    msgs = []
    for i, (c, a) in enumerate(zip(o['courses'], azs)):
        if angdiff(c['az'], a) > mpf('1e-8'):
            ok = False
            msgs.append(f'course {i + 1} az {c["az"]} vs {a}')
    for k in ('errN', 'errE', 'linear', 'perimeter'):
        if not near(o[k], orc[k], mpf('1e-6')):
            ok = False
            msgs.append(f'{k} {o[k]} vs {orc[k]}')
    if orc['precision'] is not None and not near(o['precision'], orc['precision'], mpf('1e-6') * orc['precision']):
        ok = False
        msgs.append(f'precision {o["precision"]} vs {orc["precision"]}')
    for i, (c, (n_, e_)) in enumerate(zip(o['courses'], orc['coords'])):
        if not (near(c['n'], n_, mpf('1e-6')) and near(c['e'], e_, mpf('1e-6'))):
            ok = False
            msgs.append(f'point {i + 2}: {c["n"]},{c["e"]} vs {n_},{e_}')
    if loop and area and not near(o['area'], orc['area'], mpf('1e-6') * max(1, orc['area'])):
        ok = False
        msgs.append(f'area {o["area"]} vs DMD {orc["area"]}')
    record(sec, ok, f'{label}: ' + '; '.join(msgs[:4]))


def check_traverse():
    sec = 'Traverse: angles, closure, compass rule, area'
    cases, meta = [], []
    for trial in range(240):
        n = rng.randint(3, 10)
        pts = star_polygon(n)
        if rng.random() < 0.5:
            pts = pts[::-1]
        cw = orientation_cw(pts)
        true_az = [mp_az(mpf(pts[(i + 1) % n][0]) - pts[i][0], mpf(pts[(i + 1) % n][1]) - pts[i][1]) for i in range(n)]
        true_d = [sqrt((mpf(pts[(i + 1) % n][0]) - pts[i][0]) ** 2 + (mpf(pts[(i + 1) % n][1]) - pts[i][1]) ** 2) for i in range(n)]
        noise = trial % 3 != 0     # every third traverse is perfect, so it must reproduce the true figure
        dist_txt = [f'{float(d) + (rng.uniform(-0.03, 0.03) if noise else 0):.3f}' for d in true_d]
        dists = [mpf(x) for x in dist_txt]
        start = pts[0]
        mode = trial % 4
        if mode in (0, 1):
            # interior angles; course i's angle is at its FROM station
            ints = []
            for i in range(n):
                back = true_az[i - 1] + 180
                fore = true_az[i]
                left = wrap360(back - fore)        # counterclockwise from backsight to foresight
                right = wrap360(fore - back)
                interior = left if cw else right
                ints.append(interior + (mpf(rng.uniform(-8, 8)) * SEC if noise else 0))
            txts, vals = zip(*(ang_text(a) for a in ints))
            first_txt, first_val = ang_text(true_az[0])
            rows = [{'angle': t, 'dist': d, 'to': str(i + 2)} for i, (t, d) in enumerate(zip(txts, dist_txt))]
            t = {'kind': 'loop', 'method': 'interior', 'turn': 'cw' if cw else 'ccw', 'startN': start[0], 'startE': start[1],
                 'firstDir': first_txt.replace(' ', '-', 2) if False else first_txt, 'rows': rows}
            # oracle: balance by (n-2)*180, then azimuths by deflection angles summed from course 1
            mis = sum(vals) - (n - 2) * 180
            bal = [v - mis / n for v in vals]
            azs = [first_val]
            for i in range(1, n):
                defl = 180 - bal[i]                   # deflection right for a clockwise loop
                azs.append(wrap360(first_val + sum((180 - bal[k]) if cw else -(180 - bal[k]) for k in range(1, i + 1))))
            orc = oracle_traverse(start, azs, dists, start)
            cases.append({'fn': 'traverse.computeTraverse', 'args': [t]})
            meta.append(('interior', t, azs, orc, mis, n, noise, pts))
        elif mode == 2:
            # angles right, loop, backsight to an outside point, closing angle back to it
            bsAz = mpf(rng.uniform(0, 360))
            bs_txt, bs_val = ang_text(bsAz)
            ar = [wrap360(true_az[0] - bs_val)]
            for i in range(1, n):
                ar.append(wrap360(true_az[i] - (true_az[i - 1] + 180)))
            close = wrap360(bs_val - (true_az[n - 1] + 180))
            ar = [a + (mpf(rng.uniform(-6, 6)) * SEC if noise else 0) for a in ar]
            close = close + (mpf(rng.uniform(-6, 6)) * SEC if noise else 0)
            txts, vals = zip(*(ang_text(wrap360(a)) for a in ar))
            ctxt, cval = ang_text(wrap360(close))
            rows = [{'angle': t, 'dist': d, 'to': str(i + 2)} for i, (t, d) in enumerate(zip(txts, dist_txt))]
            t = {'kind': 'loop', 'method': 'anglesRight', 'startN': start[0], 'startE': start[1], 'bsDir': bs_txt,
                 'closeAngle': ctxt, 'rows': rows}
            # oracle: total turned angle closes on the backsight; spread over n+1 angles
            computed_close = wrap360(bs_val + sum(vals) + cval + n * 180)
            mis = ((computed_close - bs_val + 180) % 360) - 180
            corr = -mis / (n + 1)
            azs = [wrap360(bs_val + sum(vals[:k + 1]) + (k + 1) * corr + k * 180) for k in range(n)]
            orc = oracle_traverse(start, azs, dists, start)
            cases.append({'fn': 'traverse.computeTraverse', 'args': [t]})
            meta.append(('anglesRight', t, azs, orc, mis, n, noise, pts))
        else:
            # connecting traverse: start on pts[0], end on pts[-1], directions typed as bearings
            m = n
            path = pts + [pts[0]] if False else pts
            seg_az = true_az[:m - 1]
            seg_d = dists[:m - 1]
            seg_txt = dist_txt[:m - 1]
            brgs = []
            azs = []
            for a in seg_az:
                a2 = a + (mpf(rng.uniform(-6, 6)) * SEC if noise else 0)
                brg = fmt_bearing_exact(float(wrap360(a2)), 1)
                brgs.append(brg)
                q = brg.split()
                dd = q[1]
                d_ = int(dd.split('°')[0]); m_ = int(dd.split('°')[1].split("'")[0]); s_ = Decimal(dd.split("'")[1].rstrip('"'))
                ang = mpf(d_) + mpf(m_) / 60 + mpf(str(s_)) / 3600
                azs.append({('N', 'E'): ang, ('S', 'E'): 180 - ang, ('S', 'W'): 180 + ang, ('N', 'W'): wrap360(360 - ang)}[(q[0], q[2])])
            end = pts[m - 1]
            rows = [{'dir': b, 'dist': d, 'to': str(i + 2)} for i, (b, d) in enumerate(zip(brgs, seg_txt))]
            t = {'kind': 'connecting', 'method': 'directions', 'startN': start[0], 'startE': start[1],
                 'endN': end[0], 'endE': end[1], 'rows': rows}
            orc = oracle_traverse(start, azs, seg_d, end)
            cases.append({'fn': 'traverse.computeTraverse', 'args': [t]})
            meta.append(('connecting', t, azs, orc, None, m - 1, noise, pts))
    res = run_js(cases)
    for (kind, t, azs, orc, mis, n, noise, pts), r in zip(meta, res):
        if 'error' in r:
            record(sec, False, f'{kind}: app refused a valid traverse: {r["error"]}')
            continue
        o = r['ok']
        compare_traverse(sec, f'{kind} n={n}', o, orc, azs, loop=kind != 'connecting')
        if mis is not None:
            record(sec, abs(mpf(val(o['angular']['misclosure'])) - mis) < mpf('1e-9'),
                   f'{kind}: angular misclosure {o["angular"]["misclosure"]} vs {mis}')
        # Adjusted figure must close exactly
        last = o['courses'][-1]
        tgt = (t['startN'], t['startE']) if kind != 'connecting' else (t['endN'], t['endE'])
        record(sec, near(last['n'], tgt[0], mpf('1e-6')) and near(last['e'], tgt[1], mpf('1e-6')),
               f'{kind}: adjusted traverse does not close: {last["n"]},{last["e"]} vs {tgt}')
        if not noise and kind != 'connecting':
            # Perfect measurements must give back the true polygon (to the 0.0005 rounding of typed values)
            ok = all(near(c['n'], pts[(i + 1) % len(pts)][0], mpf('0.01')) and near(c['e'], pts[(i + 1) % len(pts)][1], mpf('0.01'))
                     for i, c in enumerate(o['courses']))
            record(sec, ok, f'{kind}: perfect data did not reproduce the true figure')



# ---------------------------------------------------------------- least squares

def mp_azr(a, b):
    """Azimuth from a to b in radians, 0..2pi."""
    return atan2(b[1] - a[1], b[0] - a[0]) % (2 * pi)


def lsq_oracle(fixed, free, line, obs, sig_a, sig_c, ppm):
    """
    Minimize sum((f(x) - l)^2 / sigma^2) by Gauss-Newton.
    fixed: {idx: (N, E)}; free: [idx...]; line: None or (idx, N0, E0, az_rad).
    obs: list of (kind, idx..., value) with value in radians or units.
    """
    idx_cols = {}
    u = 0
    if line:
        idx_cols[line[0]] = ('s', u); u += 1
    for k in free:
        idx_cols[k] = ('ne', u); u += 2

    def coords(x):
        P = {k: (mpf(v[0]), mpf(v[1])) for k, v in fixed.items()}
        if line:
            k, n0, e0, az = line[:4]
            P[k] = (n0 + x[idx_cols[k][1]] * cos(az), e0 + x[idx_cols[k][1]] * sin(az))
        for k in free:
            c = idx_cols[k][1]
            P[k] = (x[c], x[c + 1])
        return P

    def model(x):
        P = coords(x)
        out = []
        for o in obs:
            if o[0] == 'dist':
                a, b = P[o[1]], P[o[2]]
                out.append(sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2))
            elif o[0] == 'az':
                out.append(mp_azr(P[o[1]], P[o[2]]))
            else:   # ('turn', back, at, fore, value): clockwise turn from back to fore
                out.append((mp_azr(P[o[2]], P[o[3]]) - mp_azr(P[o[2]], P[o[1]])) % (2 * pi))
        return out

    def sigma(o):
        if o[0] == 'dist':
            return sqrt(mpf(sig_c) ** 2 + (mpf(ppm) * o[-1] / 10 ** 6) ** 2)
        return mpf(sig_a) * pi / 648000

    def resid(lv, fv, o):
        d = fv - lv
        if o[0] != 'dist':
            d = (d + pi) % (2 * pi) - pi
        return d

    x = mp.matrix(u, 1)
    for k, (kind, c) in idx_cols.items():
        if kind == 's':
            x[c] = mpf(line[4])
        else:
            x[c], x[c + 1] = mpf(free_start[k][0]), mpf(free_start[k][1])
    W = [1 / sigma(o) ** 2 for o in obs]
    h = mpf(10) ** -22
    for _ in range(30):
        f0 = model(x)
        r = [resid(o[-1], f, o) for o, f in zip(obs, f0)]
        J = mp.matrix(len(obs), u)
        for c in range(u):
            x2 = x.copy(); x2[c] += h
            f1 = model(x2)
            for i, o in enumerate(obs):
                J[i, c] = resid(f0[i], f1[i], o) / h
        A = mp.matrix(u, u); g = mp.matrix(u, 1)
        for i in range(len(obs)):
            for a in range(u):
                g[a] += J[i, a] * W[i] * -r[i]
                for b in range(u):
                    A[a, b] += J[i, a] * W[i] * J[i, b]
        dx = mp.lu_solve(A, g)
        x += dx
        if max(abs(v) for v in dx) < mpf(10) ** -30:
            break
    f0 = model(x)
    v = [resid(o[-1], f, o) for o, f in zip(obs, f0)]
    vtpv = sum(vi ** 2 * w for vi, w in zip(v, W))
    return coords(x), v, vtpv, len(obs) - u


free_start = {}


def check_lsq():
    global free_start
    sec = 'Least squares traverse adjustment'
    cases, meta = [], []
    SIG_A, SIG_C, PPM = 5, mpf('0.01'), 3
    for trial in range(48):
        n = rng.randint(3, 8)
        pts = star_polygon(n)
        if rng.random() < 0.5:
            pts = pts[::-1]
        cw = orientation_cw(pts)
        P = [(mpf(a), mpf(b)) for a, b in pts]
        true_az = [mp_az(P[(i + 1) % n][0] - P[i][0], P[(i + 1) % n][1] - P[i][1]) for i in range(n)]
        true_d = [sqrt((P[(i + 1) % n][0] - P[i][0]) ** 2 + (P[(i + 1) % n][1] - P[i][1]) ** 2) for i in range(n)]
        dist_txt = [f'{float(d) + rng.uniform(-0.03, 0.03):.3f}' for d in true_d]
        mode = trial % 3
        obs, fixed, line = [], {0: P[0]}, None
        free_start = {k: P[k] for k in range(n)}
        if mode == 0:
            # Interior-angle loop with the first bearing held
            ints = []
            for i in range(n):
                back, fore = true_az[i - 1] + 180, true_az[i]
                ints.append((wrap360(back - fore) if cw else wrap360(fore - back)) + mpf(rng.uniform(-8, 8)) * SEC)
            txts, vals = zip(*(ang_text(a) for a in ints))
            first_txt, first_val = ang_text(true_az[0])
            rows = [{'angle': tx, 'dist': d, 'to': str(i + 2)} for i, (tx, d) in enumerate(zip(txts, dist_txt))]
            t = {'kind': 'loop', 'method': 'interior', 'turn': 'cw' if cw else 'ccw', 'startN': pts[0][0], 'startE': pts[0][1], 'firstDir': first_txt, 'rows': rows}
            for i in range(n):
                # an interior angle of a clockwise loop is the clockwise turn from the next station back to the previous one
                b, a, f = (i + 1) % n, i, (i - 1) % n
                if not cw:
                    b, f = f, b
                obs.append(('turn', b, a, f, radians(vals[i])))
            line = (1, P[0][0], P[0][1], radians(first_val), true_d[0])
            free = list(range(2, n))
        elif mode == 1:
            # Angles-right loop: backsight azimuth known, closing angle back to it
            bs_txt, bs_val = ang_text(mpf(rng.uniform(0, 360)))
            ar = [wrap360(true_az[0] - bs_val)] + [wrap360(true_az[i] - (true_az[i - 1] + 180)) for i in range(1, n)]
            ar = [wrap360(a + mpf(rng.uniform(-6, 6)) * SEC) for a in ar]
            close = wrap360(bs_val - (true_az[n - 1] + 180) + mpf(rng.uniform(-6, 6)) * SEC)
            txts, vals = zip(*(ang_text(a) for a in ar))
            ctxt, cval = ang_text(close)
            rows = [{'angle': tx, 'dist': d, 'to': str(i + 2)} for i, (tx, d) in enumerate(zip(txts, dist_txt))]
            t = {'kind': 'loop', 'method': 'anglesRight', 'startN': pts[0][0], 'startE': pts[0][1], 'bsDir': bs_txt, 'closeAngle': ctxt, 'rows': rows}
            obs.append(('az', 0, 1, radians(wrap360(bs_val + vals[0]))))
            for i in range(1, n):
                obs.append(('turn', i - 1, i, (i + 1) % n, radians(vals[i])))
            obs.append(('az', 0, n - 1, radians(wrap360(bs_val - cval))))
            free = list(range(1, n))
        else:
            # Connecting traverse by azimuths, start and end held
            m = n - 1
            fixed[m] = P[m]
            txts, vals = zip(*(ang_text(wrap360(true_az[i] + mpf(rng.uniform(-6, 6)) * SEC)) for i in range(m)))
            rows = [{'dir': tx, 'dist': d, 'to': str(i + 2)} for i, (tx, d) in enumerate(zip(txts, dist_txt[:m]))]
            t = {'kind': 'connecting', 'method': 'directions', 'startN': pts[0][0], 'startE': pts[0][1], 'endN': pts[m][0], 'endE': pts[m][1], 'rows': rows}
            for i in range(m):
                obs.append(('az', i, i + 1, radians(vals[i])))
            free = list(range(1, m))
        nn = n if mode != 2 else n - 1
        for i in range(nn):
            obs.append(('dist', i, (i + 1) % n, mpf(dist_txt[i])))
        coords, v, vtpv, dof = lsq_oracle(fixed, free, line, obs, SIG_A, SIG_C, PPM)
        cases.append({'fn': 'lsq.leastSquaresTraverse', 'args': [t, {'sigmaAngle': SIG_A, 'sigmaDist': str(SIG_C), 'ppm': PPM, 'units': 'ft'}]})
        meta.append((mode, n, coords, vtpv, dof))
    res = run_js(cases)
    for (mode, n, coords, vtpv, dof), r in zip(meta, res):
        label = ['interior loop', 'angles-right loop', 'connecting'][mode] + f' n={n}'
        if 'error' in r:
            record(sec, False, f'{label}: app refused: {r["error"]}')
            continue
        o = r['ok']
        ok = all(near(p['n'], coords[k][0], mpf('1e-6')) and near(p['e'], coords[k][1], mpf('1e-6')) for k, p in enumerate(o['points']))
        record(sec, ok, f'{label}: coordinates differ from the 50-digit adjustment')
        record(sec, o['dof'] == dof, f'{label}: degrees of freedom {o["dof"]} vs {dof}')
        record(sec, near(o['vtpv'], vtpv, mpf('1e-6') * max(1, vtpv)), f'{label}: vTPv {o["vtpv"]} vs {vtpv}')
        record(sec, near(o['sigma0'], sqrt(vtpv / dof), mpf('1e-6')), f'{label}: sigma0 {o["sigma0"]} vs {sqrt(vtpv / dof)}')
        # The adjusted figure is consistent: course lengths and directions come from the adjusted points
        okc = all(near(c['dist'], sqrt((coords[(i + 1) % len(coords)][0] - coords[i][0]) ** 2 + (coords[(i + 1) % len(coords)][1] - coords[i][1]) ** 2), mpf('1e-6'))
                  for i, c in enumerate(o['courses']) if mode != 2)
        record(sec, okc, f'{label}: adjusted course distances do not match the adjusted points')

# ---------------------------------------------------------------- leveling

LOOP_MM = {'first1': 4, 'first2': 5, 'second1': 6, 'second2': 8, 'third': 12}   # FGCS 1984, loop/section-to-BM closure


def r3():
    return F(rng.randint(300, 12500), 1000)


def check_level():
    sec = 'Leveling: HI, elevations, misclosure, allowable, adjustment'
    cases, meta = [], []
    for trial in range(300):
        start = F(rng.randint(10000, 999999), 1000)
        rows = [{'sta': 'BM1', 'bs': None}]
        nsetups = rng.randint(1, 12)
        for k in range(nsetups):
            bs = r3()
            rows[-1]['bs'] = bs
            for _ in range(rng.choice([0, 0, 1, 2])):
                rows.append({'sta': f'SS{k}', 'is': r3()})
            rows.append({'sta': f'TP{k + 1}' if k < nsetups - 1 else 'END', 'fs': r3()})
        kind = rng.choice(['loop', 'open', 'none'])
        units = rng.choice(['ft', 'm'])
        order = rng.choice(list(LOOP_MM) + ['ft'])
        length = rng.choice([F(rng.randint(100, 30000)), None])
        customK = F(rng.randint(1, 50), 100) if units == 'ft' else F(rng.randint(5, 30))
        # oracle by exact fractions
        hi = None
        elev = []
        setup = 0
        for i, rw in enumerate(rows):
            if i == 0:
                e = start
            elif 'fs' in rw:
                e = hi - rw['fs']
                setup += 1
            else:
                e = hi - rw['is']
            if rw.get('bs') is not None:
                hi = e + rw['bs']
            elev.append((e, setup))
        computed = elev[-1][0]
        known = start if kind == 'loop' else (computed + F(rng.randint(-60, 60), 1000) if kind == 'open' else None)
        # rise and fall cross check: sum BS - sum FS must equal the change in elevation
        sbs = sum(r['bs'] for r in rows if r.get('bs') is not None)
        sfs = sum(r['fs'] for r in rows if 'fs' in r)
        assert sbs - sfs == computed - start
        mis = computed - known if known is not None else None
        allow = None
        if mis is not None and length:
            if order == 'ft':
                allow = (mpf(customK) / 1000 * sqrt(mpf(length) / 1000)) if units == 'm' else mpf(customK) * sqrt(mpf(length) / 5280)
            else:
                km = mpf(length) / 1000 if units == 'm' else mpf(length) * mpf('0.3048') / 1000
                metres = mpf(LOOP_MM[order]) / 1000 * sqrt(km)
                allow = metres if units == 'm' else metres / mpf('0.3048')
        adj = [e - (mis * s / setup if mis is not None else 0) for e, s in elev]
        def s(x):
            return None if x is None else f'{float(x):.3f}'
        lv = {'startElev': s(start), 'kind': 'loop' if kind == 'loop' else 'open', 'endElev': s(known) if kind == 'open' else '',
              'units': units, 'order': order, 'length': str(length) if length else '', 'customK': s(customK),
              'rows': [{'sta': r['sta'], 'bs': s(r.get('bs')) or '', 'fs': s(r.get('fs')) or '', 'is': s(r.get('is')) or ''} for r in rows]}
        cases.append({'fn': 'level.computeLevel', 'args': [lv]})
        meta.append((elev, adj, mis, allow, computed, sbs, sfs))
    res = run_js(cases)
    for (elev, adj, mis, allow, computed, sbs, sfs), r in zip(meta, res):
        if 'error' in r:
            record(sec, False, f'app refused a valid level book: {r["error"]}')
            continue
        o = r['ok']
        ok = all(near(x['elev'], mpf(e.numerator) / e.denominator, mpf('1e-9')) for x, (e, _) in zip(o['rows'], elev))
        ok &= all(near(x['adjElev'], mpf(a.numerator) / a.denominator, mpf('1e-9')) for x, a in zip(o['rows'], adj))
        ok &= near(o['computedEnd'], mpf(computed.numerator) / computed.denominator, mpf('1e-9'))
        ok &= near(o['arithmetic']['sumBS'], mpf(sbs.numerator) / sbs.denominator, mpf('1e-9'))
        ok &= near(o['arithmetic']['sumFS'], mpf(sfs.numerator) / sfs.denominator, mpf('1e-9'))
        ok &= o['arithmetic']['ok'] is True
        if mis is None:
            ok &= isnan(o['misclosure'])
        else:
            ok &= near(o['misclosure'], mpf(mis.numerator) / mis.denominator, mpf('1e-9'))
        if allow is None:
            ok &= isnan(o['allowable'])
        else:
            ok &= near(o['allowable'], allow, mpf('1e-12'))
            ok &= o['pass'] == (abs(mpf(mis.numerator) / mis.denominator) <= allow)
        record(sec, ok, f'level book mismatch: mis {o["misclosure"]} vs {mis}, allow {o["allowable"]} vs {allow}, '
                        f'elevs {[x["elev"] for x in o["rows"]][:5]} vs {[float(e) for e, _ in elev][:5]}')


# ---------------------------------------------------------------- stadia

BAL_M = {'first1': (2, 4, 50), 'first2': (5, 10, 60), 'second1': (5, 10, 60), 'second2': (10, 10, 70), 'third': (10, 10, 90)}  # FGCS 1984


def check_stadia():
    sec = 'Stadia: distance, inclined sights, middle hair, level sight balance'
    cases, meta = [], []
    for trial in range(1500):
        units = rng.choice(['ft', 'm'])
        bottom = F(rng.randint(0, 9000), 1000)
        top = bottom + F(rng.randint(5, 4000), 1000)
        if rng.random() < 0.3:
            top, bottom = bottom, top
        K = rng.choice([F(100), F(100), F(rng.randint(5000, 20000), 100)])
        C = rng.choice([F(0), F(0), F(rng.randint(0, 150), 100)])
        kind = rng.choice(['none', 'vertical', 'zenith'])
        alpha = mpf(0)
        angle = None
        if kind != 'none':
            a = F(rng.randint(-300000, 300000), 10000)   # -30 to +30 degrees
            alpha = mpf(a.numerator) / a.denominator
            angle = float(a) if kind == 'vertical' else float(90 - a)
        tol = F(3, 1000) if units == 'm' else F(1, 100)
        mean = (top + bottom) / 2
        mid = mean + F(rng.randint(-20, 20), 1000)
        stz = F(rng.randint(0, 99999), 100)
        hi = F(rng.randint(400, 600), 100)
        s = abs(top - bottom)
        # Rod held plumb: the interval square to the line of sight is s*cos(a)
        D = mpf(K) * mpf(s.numerator) / s.denominator * cos(radians(alpha)) + mpf(C)
        H, V = D * cos(radians(alpha)), D * sin(radians(alpha))
        args = {'top': str(float(top)), 'bottom': str(float(bottom)), 'middle': str(float(mid)), 'K': str(float(K)), 'C': str(float(C)), 'units': units}
        if angle is not None:
            args['angle'] = angle
            args['angleKind'] = kind
        cases.append({'fn': 'stadia.stadia', 'args': [args]})
        meta.append((H, V, D, mid - mean, abs(mid - mean) <= tol, mean, mid, stz, hi, args))
    res = run_js(cases)
    el_cases = []
    for (H, V, D, md, mok, mean, mid, stz, hi, args), r in zip(meta, res):
        if 'error' in r:
            record(sec, False, f'app refused a valid stadia shot {args}: {r["error"]}')
            continue
        o = r['ok']
        ok = near(o['horizontal'], H, mpf('1e-9')) and near(o['vertical'], V, mpf('1e-9')) and near(o['slope'], D, mpf('1e-9'))
        ok &= near(o['midDiff'], mpf(md.numerator) / md.denominator, mpf('1e-9')) and o['midOk'] == mok
        record(sec, ok, f'stadia mismatch {args}: H {o["horizontal"]} vs {H}, V {o["vertical"]} vs {V}, mid {o["midOk"]} vs {mok}')
        el_cases.append(({'fn': 'stadia.stadiaElevation', 'args': [o, str(float(stz)), str(float(hi))]}, mpf(stz) + mpf(hi) + V - mpf(mid.numerator) / mid.denominator))
    for (c, want), r in zip(el_cases, run_js([c for c, _ in el_cases])):
        record(sec, 'ok' in r and near(r['ok'], want, mpf('1e-9')), f'rod elevation {r} vs {want}')

    # Level books with hairs on every sight
    cases, meta = [], []
    for trial in range(300):
        units = rng.choice(['ft', 'm'])
        order = rng.choice(list(BAL_M))
        K, C = rng.choice([(F(100), F(0)), (F(100), F(1)), (F(9950, 100), F(0))])

        def hairs(reading):
            half = F(rng.randint(50, 1500), 1000)
            off = F(rng.choice([0, 0, 0, rng.randint(-15, 15)]), 1000)
            return reading + half + off, reading - half + off, 2 * half, off
        nsetups = rng.randint(1, 10)
        rows = [{'sta': 'BM1'}]
        bs_len, fs_len, mids = [], [], []
        for k in range(nsetups):
            bs = r3() + 5
            t, b, s, off = hairs(bs)
            rows[-1].update({'bs': bs, 'bT': t, 'bB': b})
            bs_len.append(K * s + C)
            mids.append(off)
            for _ in range(rng.choice([0, 1])):
                v = r3() + 5
                t, b, s, off = hairs(v)
                rows.append({'sta': f'SS{k}', 'is': v, 'fT': t, 'fB': b})
                mids.append(off)
            fs = r3() + 5
            t, b, s, off = hairs(fs)
            rows.append({'sta': f'TP{k + 1}', 'fs': fs, 'fT': t, 'fB': b})
            fs_len.append(K * s + C)
            mids.append(off)
        rows[-1]['sta'] = 'BM1'  # a run ending on a TP is still open and has no closure
        tol = F(3, 1000) if units == 'm' else F(1, 100)
        fails = sum(1 for m in mids if abs(m) > tol)
        diffs = [b - f for b, f in zip(bs_len, fs_len)]
        cum = [sum(diffs[:i + 1]) for i in range(len(diffs))]
        conv = 1 if units == 'm' else 1 / mpf('0.3048')
        lim = BAL_M[order]
        length = sum(bs_len) + sum(fs_len)
        km = mpf(length) / 1000 if units == 'm' else mpf(length) * mpf('0.3048') / 1000
        allow = mpf(LOOP_MM[order]) / 1000 * sqrt(km) * conv
        fstr = lambda x: f'{float(x):.3f}'
        lv = {'startElev': '100', 'kind': 'loop', 'units': units, 'order': order, 'length': '', 'stadia': 'on',
              'stadiaK': str(float(K)), 'stadiaC': str(float(C)),
              'rows': [{k2: (fstr(v) if isinstance(v, F) else v) for k2, v in r.items()} for r in rows]}
        cases.append({'fn': 'level.computeLevel', 'args': [lv]})
        meta.append((bs_len, fs_len, diffs, cum, length, allow, fails, conv, lim))
    for (bs_len, fs_len, diffs, cum, length, allow, fails, conv, lim), r in zip(meta, run_js(cases)):
        if 'error' in r:
            record(sec, False, f'app refused a level book with stadia: {r["error"]}')
            continue
        o = r['ok']
        st = o['stadia']
        fq = lambda x: mpf(x.numerator) / x.denominator
        ok = len(st['setups']) == len(diffs)
        for x, b, f, d, c in zip(st['setups'], bs_len, fs_len, diffs, cum):
            ok &= near(x['bs'], fq(b), mpf('1e-9')) and near(x['fs'], fq(f), mpf('1e-9'))
            ok &= near(x['diff'], fq(d), mpf('1e-9')) and near(x['cum'], fq(c), mpf('1e-9'))
            ok &= x['setupOk'] == (abs(fq(d)) <= lim[0] * conv) and x['cumOk'] == (abs(fq(c)) <= lim[1] * conv)
            ok &= x['sightOk'] == (max(fq(b), fq(f)) <= lim[2] * conv)
        ok &= near(st['length'], fq(length), mpf('1e-9')) and o['lengthSource'] == 'stadia'
        ok &= near(o['length'], fq(length), mpf('1e-9')) and near(o['allowable'], allow, mpf('1e-12'))
        ok &= st['midFails'] == fails
        record(sec, ok, f'level stadia mismatch: length {st["length"]} vs {float(length)}, fails {st["midFails"]} vs {fails}')


# ---------------------------------------------------------------- curves

def mp_inv(a, b):
    dn, de = b[0] - a[0], b[1] - a[1]
    return sqrt(dn * dn + de * de), wrap360(degrees(atan2(de, dn)))


def check_curves():
    sec = 'Curves: horizontal parts, stations, deflections, coordinates; vertical curve elevations'
    cases, meta = [], []
    known_keys = ['R', 'Da', 'Dc', 'T', 'L', 'LC', 'E', 'M']
    for trial in range(800):
        units = rng.choice(['ft', 'm'])
        dsec = rng.randint(60, 179 * 3600)                  # whole seconds, 0°01' to 179°
        delta = mpf(dsec) / 3600
        R = mpf(rng.randint(5000, 500000)) / 100            # 50 to 5000
        right = rng.random() < 0.5
        back = mpf(rng.randint(0, 360 * 3600 - 1)) / 3600
        PI = (mpf(rng.randint(100000, 900000)) / 100, mpf(rng.randint(100000, 900000)) / 100)
        s = 1 if right else -1
        # Geometry: center, PC and PT on the circle; PI where the two tangents cross
        # Center at the origin, PC and PT on the circle, PI where the two tangents cross, then shift so the PI lands on its coordinates
        cen = (mpf(0), mpf(0))
        th_pc = radians(back - s * 90)                      # direction center -> PC
        th_pt = radians(back - s * 90 + s * delta)
        PCl = (R * cos(th_pc), R * sin(th_pc))
        PTl = (R * cos(th_pt), R * sin(th_pt))
        t1 = (cos(radians(back)), sin(radians(back)))       # back tangent direction
        t2 = (cos(radians(back + s * delta)), sin(radians(back + s * delta)))
        # Solve PCl + a*t1 = PTl + c*t2 for a
        det = t1[0] * (-t2[1]) - (-t2[0]) * t1[1]
        rx, ry = PTl[0] - PCl[0], PTl[1] - PCl[1]
        a = (rx * (-t2[1]) - (-t2[0]) * ry) / det
        PIl = (PCl[0] + a * t1[0], PCl[1] + a * t1[1])
        shift = (PI[0] - PIl[0], PI[1] - PIl[1])
        mv = lambda p: (p[0] + shift[0], p[1] + shift[1])
        PCg, PTg, CEN = mv(PCl), mv(PTl), mv(cen)
        T = mp_inv(PCg, PI)[0]
        LC = mp_inv(PCg, PTg)[0]
        L = R * radians(delta)
        E = mp_inv(PI, CEN)[0] - R
        mid = ((PCg[0] + PTg[0]) / 2, (PCg[1] + PTg[1]) / 2)
        M = R - mp_inv(CEN, mid)[0]
        parts = {'R': R, 'T': T, 'L': L, 'LC': LC, 'E': E, 'M': M, 'Da': mpf(18000) / (pi * R), 'Dc': degrees(2 * mp.asin(mpf(50) / R))}
        known = rng.choice(known_keys if units == 'ft' else ['R', 'T', 'L', 'LC', 'E', 'M'])
        value = parts[known]
        if known in ('E', 'M') and delta < 1:
            known, value = 'R', R                           # E and M are too small to give R back to 1e-9
        sta_pi = mpf(rng.randint(0, 9999999)) / 100
        interval = rng.choice([10, 20, 25, 50, 100])
        args = {'delta': float(delta), 'known': known, 'value': mp.nstr(value, 20), 'dir': 'R' if right else 'L', 'units': units,
                'stationAt': 'PI', 'station': mp.nstr(sta_pi, 12), 'interval': str(interval),
                'piN': mp.nstr(PI[0], 15), 'piE': mp.nstr(PI[1], 15), 'backAz': float(back)}
        cases.append({'fn': 'curves.horizontalCurve', 'args': [args]})
        meta.append((args, parts, sta_pi, interval, PCg, PTg, CEN, back, s, R, delta))
    res = run_js(cases)
    for (args, parts, sta_pi, interval, PCg, PTg, CEN, back, s, R, delta), r in zip(meta, res):
        if 'error' in r:
            record(sec, False, f'app refused a valid curve {args}: {r["error"]}')
            continue
        o = r['ok']
        rel = lambda x, w: near(x, w, mpf('1e-8') * max(1, abs(w)))
        ok = all(rel(o[k], parts[k]) for k in ('R', 'T', 'L', 'LC', 'E', 'M', 'Da'))
        ok &= rel(o['Dc'], parts['Dc']) if R >= 50 else True
        pc_sta = sta_pi - parts['T']
        ok &= near(o['stations']['PC'], pc_sta, mpf('1e-6')) and near(o['stations']['PT'], pc_sta + parts['L'], mpf('1e-6'))
        ok &= near(o['coords']['PC']['n'], PCg[0], mpf('1e-6')) and near(o['coords']['PC']['e'], PCg[1], mpf('1e-6'))
        ok &= near(o['coords']['PT']['n'], PTg[0], mpf('1e-6')) and near(o['coords']['PT']['e'], PTg[1], mpf('1e-6'))
        ok &= near(o['coords']['center']['n'], CEN[0], mpf('1e-6')) and near(o['coords']['center']['e'], CEN[1], mpf('1e-6'))
        # Every stake: on the circle at its arc distance, and the deflection/chord measured back from the PC
        stakes = o['stakes']
        want = [pc_sta] + [k * interval for k in range(int(mp.floor(pc_sta / interval)) + 1, int(mp.ceil((pc_sta + parts['L']) / interval)) + 1)
                           if pc_sta + mpf('1e-7') < k * interval < pc_sta + parts['L'] - mpf('1e-7')] + [pc_sta + parts['L']]
        ok &= len(stakes) == len(want)
        for st, w in zip(stakes, want):
            arc = w - pc_sta
            th = radians(back - s * 90) + s * arc / R
            P = (CEN[0] + R * cos(th), CEN[1] + R * sin(th))
            chord, az = mp_inv(PCg, P) if arc > 0 else (mpf(0), wrap360(back))
            defl = angdiff(az, back) if arc > 0 else mpf(0)
            ok &= near(st['sta'], w, mpf('1e-6')) and near(st['chord'], chord, mpf('1e-6')) and near(st['defl'], defl, mpf('1e-8'))
            ok &= near(st['n'], P[0], mpf('1e-6')) and near(st['e'], P[1], mpf('1e-6'))
        record(sec, ok, f'horizontal curve mismatch {args}')

    # Vertical curves against a quadratic Bezier through PVC, PVI, PVT (exact fractions)
    cases, meta = [], []
    for trial in range(800):
        g1 = F(rng.randint(-800, 800), 100)
        g2 = F(rng.randint(-800, 800), 100)
        L = F(rng.randint(20, 2000) * 5)
        pvi = F(rng.randint(100000, 9000000), 100)
        zpvi = F(rng.randint(10000, 300000), 100)
        interval = rng.choice([10, 20, 25, 50, 100])
        at = pvi + F(rng.randint(-int(L), int(L)), 2)
        pvc, pvt = pvi - L / 2, pvi + L / 2
        z0, z2 = zpvi - g1 / 100 * L / 2, zpvi + g2 / 100 * L / 2

        def bez(x, pvc=pvc, pvt=pvt, z0=z0, z2=z2, zpvi=zpvi, g1=g1, g2=g2, L=L):   # bind this trial's values
            if x <= pvc:
                return z0 + g1 / 100 * (x - pvc)
            if x >= pvt:
                return z2 + g2 / 100 * (x - pvt)
            t = (x - pvc) / L                               # x is linear in t for the Bezier, since the PVI is halfway
            return (1 - t) ** 2 * z0 + 2 * t * (1 - t) * zpvi + t * t * z2
        args = {'g1': str(float(g1)), 'g2': str(float(g2)), 'length': str(int(L)), 'pviSta': str(float(pvi)), 'pviElev': str(float(zpvi)),
                'interval': str(interval), 'at': str(float(at)), 'units': rng.choice(['ft', 'm'])}
        den = z0 - 2 * zpvi + z2
        turn = None
        if den != 0:
            tt = (z0 - zpvi) / den
            if 0 < tt < 1:
                turn = (pvc + tt * L, bez(pvc + tt * L))
        cases.append({'fn': 'curves.verticalCurve', 'args': [args]})
        meta.append((args, bez, pvc, pvt, z0, z2, turn, at, g1, g2, L))
    res = run_js(cases)
    fq = lambda x: mpf(x.numerator) / x.denominator
    for (args, bez, pvc, pvt, z0, z2, turn, at, g1, g2, L), r in zip(meta, res):
        if 'error' in r:
            record(sec, False, f'app refused a valid vertical curve {args}: {r["error"]}')
            continue
        o = r['ok']
        ok = near(o['pvc']['elev'], fq(z0), mpf('1e-9')) and near(o['pvt']['elev'], fq(z2), mpf('1e-9'))
        ok &= near(o['pvc']['sta'], fq(pvc), mpf('1e-9')) and near(o['pvt']['sta'], fq(pvt), mpf('1e-9'))
        A = g2 - g1
        ok &= (o['K'] == {'nonfinite': 'Infinity'}) if A == 0 else near(o['K'], fq(L / abs(A)), mpf('1e-12') * fq(L / abs(A)))   # relative: a 0.01% grade change gives K in the millions
        ok &= near(o['middle'], fq(bez(pvc + L / 2) - (z0 + g1 / 100 * L / 2)), mpf('1e-9'))   # curve minus PVI
        if turn is None:
            ok &= o['turning'] is None
        else:
            ok &= o['turning'] is not None and near(o['turning']['sta'], fq(turn[0]), mpf('1e-7')) and near(o['turning']['elev'], fq(turn[1]), mpf('1e-9'))
        for row in o['rows']:
            x = F(str(row['sta'])) if isinstance(row['sta'], float) else F(row['sta'])
            ok &= near(row['elev'], fq(bez(x)), mpf('1e-7'))
        ok &= near(o['at']['elev'], fq(bez(at)), mpf('1e-9'))
        record(sec, ok, f'vertical curve mismatch {args}')


# ---------------------------------------------------------------- sewer

def check_sewer():
    sec = 'Sewer: measure downs, feet-inches, inverts, depth, slope'
    cases, meta = [], []
    for _ in range(500):
        ft = rng.randint(0, 30)
        inch = rng.randint(0, 11)
        e8 = rng.choice([0, 0, 1, 2, 3, 4, 5, 6, 7])
        frac = F(e8, 8)
        want = ft + (inch + frac) / 12
        fr = f'{(frac).numerator}/{(frac).denominator}' if e8 else ''
        forms = [f"{ft}'{inch}{' ' + fr if fr else ''}\"", f"{ft}' {inch}{' ' + fr if fr else ''}\"", f'{ft}-{inch}{"-" + fr if fr else ""}',
                 f'{ft} {inch}{" " + fr if fr else ""}', f'{ft}ft {inch}{" " + fr if fr else ""}in', f"{ft}'-{inch}{' ' + fr if fr else ''}\""]
        for s in forms:
            cases.append({'fn': 'sewer.parseMeasure', 'args': [s, 'ft']})
            meta.append(('parse', s, want))
        dec = F(rng.randint(0, 30000), 1000)
        for s in [f'{float(dec):.3f}', f"{float(dec):.2f}'", f'{float(dec):.2f} ft']:
            cases.append({'fn': 'sewer.parseMeasure', 'args': [s, 'ft']})
            meta.append(('parse', s, F(s.rstrip("' ft"))))
        cases.append({'fn': 'sewer.parseMeasure', 'args': [f'{float(dec):.3f}', 'm']})
        meta.append(('parse', f'{float(dec):.3f} m', F(f'{float(dec):.3f}')))
        # inches only
        cases.append({'fn': 'sewer.parseMeasure', 'args': [f'{inch}"', 'ft']})
        meta.append(('parse', f'{inch}"', F(inch, 12)))
        v = rng.uniform(0, 30)
        cases.append({'fn': 'sewer.feetInches', 'args': [v]})
        meta.append(('fi', v, None))
    for s in ['-1', '-6-5', '-0.5', '6 12', '6 13/8', 'abc', '6 5/0', "6'5\" 3", '6 1/2', '6-1/2', '12"', '6 51/2', '6.5 1/2"']:
        cases.append({'fn': 'sewer.parseMeasure', 'args': [s, 'ft']})
        meta.append(('bad', s, None))
    # unambiguous hand-worked cases
    for s, w in [("6' 1/2\"", 6 + F(1, 24)), ('6 11/16"', F(6 * 16 + 11, 16 * 12)), ("6' 11/16\"", 6 + F(11, 16 * 12)),
                 ('6-11-11/16', 6 + (11 + F(11, 16)) / 12), ("6'-5\"", 6 + F(5, 12)), ('6′ 5½″'.replace('½', ' 1/2'), 6 + F(11, 24)),
                 ('6.5 in', F(65, 120)), ("6'5.25\"", 6 + F(525, 1200)), ('.5', F(1, 2))]:
        cases.append({'fn': 'sewer.parseMeasure', 'args': [s, 'ft']})
        meta.append(('parse', s, w))
    for s in ["6'5\""]:
        cases.append({'fn': 'sewer.parseMeasure', 'args': [s, 'm']})
        meta.append(('bad', s + ' (metres job)', None))
    res = run_js(cases)
    for (kind, s, want), r in zip(meta, res):
        got = r.get('ok')
        if kind == 'parse':
            record(sec, near(got, mpf(want.numerator) / want.denominator, mpf('1e-12')), f'parseMeasure({s!r}) = {got}, want {float(want)}')
        elif kind == 'bad':
            record(sec, isnan(got), f'parseMeasure({s!r}) should be rejected, got {got}')
        else:
            e = int((Decimal(s) * 96).quantize(Decimal(1), rounding=ROUND_HALF_UP))
            if abs((Decimal(s) * 96) % 1 - Decimal('0.5')) < Decimal('1e-9'):
                continue
            ft, rem = divmod(e, 96)
            inch, eighths = divmod(rem, 8)
            fr = F(eighths, 8)
            w = f"{ft}' {inch}" + (f'-{fr.numerator}/{fr.denominator}' if eighths else '') + '"'
            record(sec, got == w, f'feetInches({s}) = {got}, want {w}')

    # structures and runs
    cases, meta = [], []
    for _ in range(200):
        rimA, rimB = F(rng.randint(80000, 120000), 1000), F(rng.randint(80000, 120000), 1000)
        mdA = [F(rng.randint(2000, 20000), 1000) for _ in range(rng.randint(1, 4))]
        mdB = [F(rng.randint(2000, 20000), 1000) for _ in range(rng.randint(1, 4))]
        sumpA = max(mdA) + F(rng.randint(0, 500), 1000)
        length = F(rng.randint(20000, 400000), 1000)
        A = {'name': 'MH-1', 'rim': f'{float(rimA):.3f}', 'sump': f'{float(sumpA):.3f}',
             'pipes': [{'md': f'{float(m):.3f}', 'to': 'MH-2' if i == 0 else '', 'length': f'{float(length):.3f}' if i == 0 else ''} for i, m in enumerate(mdA)]}
        B = {'name': 'MH-2', 'rim': f'{float(rimB):.3f}', 'sump': '',
             'pipes': [{'md': f'{float(m):.3f}', 'to': 'mh-1 ' if i == 0 else ''} for i, m in enumerate(mdB)]}
        cases.append({'fn': 'sewer.computeStructure', 'args': [A, 'ft']})
        cases.append({'fn': 'sewer.computeStructure', 'args': [B, 'ft']})
        meta.append((rimA, mdA, sumpA, rimB, mdB, length))
    res = run_js(cases)
    run_cases = []
    for i, (rimA, mdA, sumpA, rimB, mdB, length) in enumerate(meta):
        a, b = res[2 * i]['ok'], res[2 * i + 1]['ok']
        ok = all(near(p['invert'], float(rimA - m), mpf('1e-9')) for p, m in zip(a['pipes'], mdA))
        ok &= all(near(p['invert'], float(rimB - m), mpf('1e-9')) for p, m in zip(b['pipes'], mdB))
        ok &= near(a['depth'], float(max(mdA + [sumpA])), mpf('1e-9')) and near(b['depth'], float(max(mdB)), mpf('1e-9'))
        ok &= near(a['sumpElev'], float(rimA - sumpA), mpf('1e-9'))
        ok &= near(a['lowInvert'], float(rimA - max(mdA)), mpf('1e-9'))
        record(sec, ok, f'structure reduction mismatch {a} {b}')
        run_cases.append({'fn': 'sewer.pipeRuns', 'args': [[a, b]]})
    runs = run_js(run_cases)
    for (rimA, mdA, sumpA, rimB, mdB, length), r in zip(meta, runs):
        o = r['ok'][0]
        invA, invB = rimA - mdA[0], rimB - mdB[0]
        fall = invA - invB
        up, down = ('MH-1', 'mh-1 ') if fall >= 0 else ('MH-2', 'MH-1')
        slope = abs(fall) / length
        ok = near(o['slope'], float(slope), mpf('1e-12')) and near(o['fall'], float(abs(fall)), mpf('1e-9'))
        ok &= near(o['upInv'], float(max(invA, invB)), mpf('1e-9')) and near(o['downInv'], float(min(invA, invB)), mpf('1e-9'))
        ok &= (o['from'] == 'MH-1') == (fall >= 0)
        record(sec, ok, f'pipe run mismatch {o} vs fall {float(fall)} slope {float(slope)}')


# ---------------------------------------------------------------- control ties

def check_ties():
    sec = 'Control ties: directions and sketch offsets'
    card = {'N': 0, 'NNE': 22.5, 'NE': 45, 'ENE': 67.5, 'E': 90, 'ESE': 112.5, 'SE': 135, 'SSE': 157.5, 'S': 180,
            'SSW': 202.5, 'SW': 225, 'WSW': 247.5, 'W': 270, 'WNW': 292.5, 'NW': 315, 'NNW': 337.5}
    cases, meta = [], []
    for k, v in card.items():
        cases.append({'fn': 'notes.parseTieDirection', 'args': [k.lower()]})
        meta.append((k, v))
    ties = [{'object': f'o{i}', 'dist': f'{rng.uniform(1, 200):.2f}', 'dir': rng.choice(list(card) + ['N45.3015E', '212.1530', 'S 12 05 00 W'])} for i in range(60)]
    cases.append({'fn': 'notes.tieGeometry', 'args': [ties]})
    res = run_js(cases)
    for (k, v), r in zip(meta, res[:-1]):
        record(sec, near(r['ok']['az'], v, 1e-12) and r['ok']['approx'] is True, f'{k}: {r}')
    for t, g in zip(ties, res[-1]['ok']):
        d = t['dir']
        az = card.get(d)
        if az is None:
            if d.startswith(('N', 'S')):
                q = d.replace('.', ' ').split() if ' ' in d else None
            az = {'N45.3015E': 45 + 30 / 60 + 15 / 3600, '212.1530': 212 + 15 / 60 + 30 / 3600, 'S 12 05 00 W': 180 + 12 + 5 / 60}[d]
        n_, e_ = mp_forward((0, 0), az, mpf(t['dist']))
        record(sec, near(g['n'], n_, mpf('1e-9')) and near(g['e'], e_, mpf('1e-9')), f'tie {t}: {g}')


# ---------------------------------------------------------------- grade staking

def sta_text(hund, base):
    """Station text from a whole number of hundredths (ft) or thousandths (m)."""
    neg = hund < 0
    q = abs(hund)
    scale = 100 if base == 100 else 1000
    whole, frac = divmod(q, scale)
    a, b = divmod(whole, base)
    w = 2 if base == 100 else 3
    return f"{'-' if neg else ''}{a}+{b:0{w}d}.{frac:0{w}d}"


def half_up(x, d):
    q = Decimal(x.numerator) / Decimal(x.denominator) if isinstance(x, F) else Decimal(str(x))
    return abs(q).quantize(Decimal(1).scaleb(-d), rounding=ROUND_HALF_UP)


def check_grade():
    sec = 'Grade staking: stations, profile grades, grade rod, cut/fill text'
    # Stations: format and read back
    cases, meta = [], []
    for _ in range(1500):
        units = rng.choice(['ft', 'm'])
        base = 100 if units == 'ft' else 1000
        h = rng.randint(-5000, 500000)
        want = sta_text(h, base)
        v = F(h, 100 if units == 'ft' else 1000)
        cases.append({'fn': 'grade.formatStation', 'args': [float(v), units]})
        cases.append({'fn': 'grade.parseStation', 'args': [want, units]})
        meta.append((want, v, units))
    res = run_js(cases)
    for i, (want, v, units) in enumerate(meta):
        f, p = res[2 * i], res[2 * i + 1]
        record(sec, f.get('ok') == want, f'formatStation({float(v)}, {units}) = {f}, want {want}')
        record(sec, 'ok' in p and near(p['ok'], v, mpf('1e-9')), f'parseStation({want}) = {p}, want {float(v)}')

    # Whole sheets: profile or grade line, level or elevation shots
    cases, meta = [], []
    for _ in range(700):
        units = rng.choice(['ft', 'm'])
        base = 100 if units == 'ft' else 1000
        d = 2 if units == 'ft' else 3
        stakes, want = [], []
        if rng.random() < 0.5:
            n = rng.randint(2, 5)
            stas = sorted(rng.sample(range(0, 200000, 25), n))
            pts = [(F(s, 100), F(rng.randint(10000, 99999), 100)) for s in stas]
            design = {'mode': 'profile', 'points': [{'sta': sta_text(s * 1, base) if units == 'ft' else sta_text(s * 10, base), 'elev': str(float(e))} for s, e in zip(stas, (e for _, e in pts))]}
            lo, hi_s = pts[0][0], pts[-1][0]

            def des(x, pts=pts):
                for (a, ea), (b, eb) in zip(pts, pts[1:]):
                    if a <= x <= b:
                        return ea + (eb - ea) * (x - a) / (b - a)
            pick = lambda: F(rng.randint(int(lo * 100), int(hi_s * 100)), 100)
        else:
            s0 = F(rng.randint(0, 100000), 100)
            e0 = F(rng.randint(10000, 99999), 100)
            gr = F(rng.randint(-8000, 8000), 1000)
            design = {'mode': 'grade', 'sta': sta_text(int(s0 * 100), base) if units == 'ft' else sta_text(int(s0 * 1000), base), 'elev': str(float(e0)), 'grade': str(float(gr))}
            des = lambda x, s0=s0, e0=e0, gr=gr: e0 + gr / 100 * (x - s0)
            pick = lambda: F(rng.randint(0, 200000), 100)
        rod = rng.random() < 0.6
        hi = F(rng.randint(10000, 99999), 100) + 5
        for _ in range(rng.randint(1, 6)):
            x = pick()
            dz = des(x)
            ground = dz + F(rng.randint(-600, 600), 100)
            if rng.random() < 0.1:
                ground = dz + F(rng.choice([-1, 1]) * 5, 10 ** (d + 1))   # exactly half a unit: rounds away from zero
            shot = hi - ground if rod else ground
            sx = sta_text(int(x * 100), base) if units == 'ft' else sta_text(int(x * 1000), base)
            stakes.append({'sta': sx, 'off': rng.choice(['', '10 L', '5.5 R']), 'to': 'CL', 'shot': str(float(shot))})
            cf = dz - ground
            q = half_up(cf, d)
            txt = 'ON GRADE' if q == 0 else f"{'C' if cf < 0 else 'F'} {q:.{d}f}"
            want.append((dz, ground, hi - dz if rod else None, cf, txt))
        g = {'design': design, 'shots': 'rod' if rod else 'elev', 'hi': str(float(hi)), 'stakes': stakes}
        cases.append({'fn': 'grade.computeGradeSheet', 'args': [g, units]})
        meta.append((g, units, want))
    res = run_js(cases)
    for (g, units, want), r in zip(meta, res):
        if 'error' in r:
            record(sec, False, f'app threw on a grade sheet: {r["error"]}')
            continue
        rows = r['ok']['rows']
        if len(rows) != len(want):
            record(sec, False, f'{len(rows)} rows for {len(want)} stakes')
            continue
        for row, (dz, ground, grod, cf, txt) in zip(rows, want):
            if row['error']:
                record(sec, False, f'app refused a valid stake {row["sta"]}: {row["error"]} ({g["design"]})')
                continue
            ok = near(row['design'], dz, mpf('1e-7')) and near(row['shotElev'], ground, mpf('1e-7')) and near(row['cutFill'], cf, mpf('1e-7'))
            if grod is not None:
                ok &= near(row['gradeRod'], grod, mpf('1e-7'))
            record(sec, ok, f'stake {row["sta"]}: design {row["design"]} vs {float(dz)}, cut/fill {row["cutFill"]} vs {float(cf)}')
            record(sec, row['cfText'] == txt, f'stake {row["sta"]} cut/fill text {row["cfText"]}, want {txt} (exact {cf})')


# ---------------------------------------------------------------- line offsets

def check_offsets():
    sec = 'Line offsets: coordinates, own elevation, following the line'
    cases, meta = [], []
    cents = lambda lo, hi: F(rng.randint(lo, hi), 100)
    for _ in range(600):
        a = [cents(100000, 900000), cents(100000, 900000), cents(0, 90000)]
        b = [a[0] + cents(-50000, 50000), a[1] + cents(500, 50000), a[2] + cents(-2000, 2000)]
        d, x = cents(1, 10000), cents(1, 3000)
        side, mode = rng.choice('LR'), rng.choice(['level', 'graded', 'line'])
        z1, z2, dz = cents(0, 90000), cents(0, 90000), cents(-500, 500)
        s = lambda q: f'{float(q):.2f}'
        o = {'dist': s(d), 'side': side, 'elev': 'line' if mode == 'line' else 'own', 'z1': s(z1), 'z2': s(z2) if mode == 'graded' else '', 'dz': s(dz)}
        end = lambda p: dict(zip('nez', map(s, p)))
        cases.append({'fn': 'offset.computeLineOffsets', 'args': [{'a': end(a), 'b': end(b), 'offsets': [o], 'extend': s(x), 'others': '3.25'}]})
        meta.append((a, b, d, x, side, mode, z1, z2, dz))
    m = lambda q: mpf(q.numerator) / q.denominator
    for (a, b, d, x, side, mode, z1, z2, dz), res in zip(meta, run_js(cases)):
        L, az = mp_inv((m(a[0]), m(a[1])), (m(b[0]), m(b[1])))[:2]
        lo, hi = {'level': (z1, z1), 'graded': (z1, z2), 'line': (a[2] + dz, b[2] + dz)}[mode]
        want = sorted([mpf(0), L, -m(x), L + m(x), mpf('3.25')])
        got = res['ok']['points']
        record(sec, len(got) == len(want), f'{len(got)} points, want {len(want)}')
        for t, p in zip(want, got):
            A, B = radians(az), radians(az + (90 if side == 'R' else -90))
            n = m(a[0]) + t * cos(A) + m(d) * cos(B)
            e = m(a[1]) + t * sin(A) + m(d) * sin(B)
            z = m(lo) + (m(hi) - m(lo)) * min(max(t / L, mpf(0)), mpf(1))
            record(sec, near(p['n'], n, mpf('1e-7')) and near(p['e'], e, mpf('1e-7')) and near(p['z'], z, mpf('1e-7')),
                   f'{mode} at {float(t)}: {p["n"]}, {p["e"]}, {p["z"]} vs {float(n)}, {float(e)}, {float(z)}')


# ---------------------------------------------------------------- display rounding

def check_rounding():
    sec = 'Display rounding (elevations, coordinates, slopes)'
    cases, meta = [], []
    for _ in range(3000):
        places = rng.randint(1, 6)
        whole = rng.randint(-99999, 99999)
        txt = f'{whole}.{rng.randint(0, 10 ** places - 1):0{places}d}'
        d = rng.randint(0, 4)
        cases.append({'fn': 'num.fixed', 'args': [float(txt), d]})
        meta.append((txt, d))
    res = run_js(cases)
    for (txt, d), r in zip(meta, res):
        q = Decimal(txt)
        w = abs(q).quantize(Decimal(1).scaleb(-d), rounding=ROUND_HALF_UP)
        w = ('-' if q < 0 and w != 0 else '') + f'{w:.{d}f}'
        record(sec, r['ok'] == w, f'fixed({txt}, {d}) = {r["ok"]}, want {w}')


# ---------------------------------------------------------------- main

if __name__ == '__main__':
    for fn in (check_angles, check_cogo, check_traverse, check_lsq, check_level, check_stadia, check_grade, check_curves, check_offsets, check_sewer, check_ties, check_rounding):
        fn()
    total_fail = 0
    print(f'Survey Sam independent math check (seed {seed}, {mp.dps}-digit reference)\n')
    for section, (p, f, msgs) in results.items():
        print(f'{"PASS" if not f else "FAIL"}  {section}: {p} checks passed, {f} failed')
        for m in msgs:
            print('      ' + m)
        total_fail += f
    print(f'\n{sum(r[0] for r in results.values())} checks passed, {total_fail} failed')
    sys.exit(1 if total_fail else 0)
