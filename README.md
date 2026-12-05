# Survey Buddy

A web app for survey field work that runs on a phone or PC. There's no build step: open `index.html` from any static host, such as GitHub Pages.

## What works now
- **Jobs.** Each job has its own settings for feet or meters, bearings or azimuths, how many decimals to show on seconds, and coordinate decimals. Jobs are saved in the browser, and you can back them up or restore them with a JSON file.
- **Traverse calculator.** It handles a closed loop or a connecting traverse, entered as interior angles, angles right, or bearings and azimuths. It gives angular misclosure and balancing, linear misclosure, precision ratio, a compass rule (Bowditch) adjustment, adjusted coordinates, area in sq ft and acres or m² and hectares, a sketch, CSV export and a text report.
- **COGO.** Inverse, a point from a direction and distance, three kinds of intersection (direction and direction, distance and distance, direction and distance), and an angle converter.
- **Points.** A list of points per job, with PNEZD CSV import and export.

Angles can be typed as `45.3015` (DDD.MMSS), `45 30 15` or `45°30'15"`, and bearings as `N45.3015E`.

## Tests
```
node --test tests/*.test.mjs
```

## Math audit
`audit/verify.py` re-derives every calculation with 50-digit arithmetic and exact fractions, using different textbook methods where possible (double meridian distances for area, the sine and cosine rules for intersections, summed deflection angles for traverses), then runs the app's own code on the same inputs and compares. One run is about 23,000 checks.
```
pip install mpmath
python3 audit/verify.py            # exits 1 on any mismatch
python3 audit/verify.py --seed 7   # a different random batch
```
