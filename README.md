# Survey Sam

![SurveySam — Surveying. Simplified.](img/banner.webp)

A web app for survey field work that runs on a phone or PC. There's no build step: open `index.html` from any static host, such as GitHub Pages.

## What works now
- **Jobs.** Each job has its own settings for feet or meters, bearings or azimuths, how many decimals to show on seconds, and coordinate decimals. Jobs are saved in the browser, and you can back them up or restore them with a JSON file.
- **Traverse calculator.** It handles a closed loop or a connecting traverse, entered as interior angles, angles right, or bearings and azimuths. It shows the unadjusted courses as measured, then angular misclosure and balancing, linear misclosure, precision ratio, and a choice of adjustment: least squares (weighted by angle and distance standard errors, with residuals, standard error of unit weight, a chi-square test and coordinate standard deviations) or compass rule (Bowditch). It also gives adjusted coordinates, area in sq ft and acres or m² and hectares, a sketch, CSV export and a text report.
- **COGO.** Inverse, a point from a direction and distance, three kinds of intersection (direction and direction, distance and distance, direction and distance), and an angle converter with a bearing ↔ azimuth mode (either way, all four quadrants, due directions, back bearing and back azimuth).
- **Line offsets.** Type the two ends of a line (or pick saved points) and add any number of offsets left or right. You get a point square to each end, plus any at an interval, past the ends or at distances you list. Each offset has its own elevation and never takes the slope of the line unless you pick "Follow the line", which still holds the end elevation past A and B. Save to Points (numbers in use are skipped), CSV and PDF.
- **AI helper (optional).** Off by default. Turn it on in Settings with your own Claude or OpenAI API key, then describe the offsets you want in plain words on the Line offsets screen. The AI only fills in the boxes, you check them first, and the app does the math. The key stays in that browser (`js/ai.js`), never in jobs or backups.
- **Points.** A list of points per job, with CSV export.
- **KMZ for Google Earth.** Save KMZ on the Points screen, or on any file in File Explorer, makes a file with a labeled pin per point (description, N, E and elevation in the details). Pick the job's NAD83 state plane zone, or for local coordinates give the lat/long of one or two points; without any, monuments and control ties that have GPS are used. The dialog links to where the first point lands so you can check it before saving. Pins sit on the ground surface. Built in `js/kmz.js`, with no library.
- **Data collector import.** Points → Import a file reads, on the device:
  - CSV or TXT point files in any column order (PNEZD, PENZD, NEZ and so on), comma, tab, space or semicolon separated, with a header row recognized when there is one. You confirm the columns in a preview before anything is added.
  - Carlson SurvCE/SurvPC `.rw5`: stored points, GPS grid points (GS) and side shots reduced from the setup, backsight, HI and HR. A chain of TR shots can become an angles-right traverse. Shots to stored points are listed as checks.
  - Trimble JobXML (`.jxl`): reduced grid points, skipping deleted ones. JobXML stores meters, so you pick US survey or international feet for a feet job.
  - Leica GSI-8 and GSI-16: points from words 81/82/83, and digital level readings (331/332/333) as a level run with its length from the sight distances.
  Parsers are in `js/collector.js` with sample files in `tests/samples/`.

- **Boundary notes.** One record per monument: take a photo (or several), tap in what it is (found, set, reset, not found or destroyed; type, size, cap, color, stamping, above or below grade, condition, held or not) and get a plat-ready sentence. The photo's lat/long is turned into state plane coordinates (all 122 NAD83 zones, in `js/spcs.js`, checked against PROJ) and the closest shots in Points or an imported CSV are offered, monument codes first; a clear winner is picked automatically. "Find my zone" works out the zone from the photos. Jobs on local coordinates are fitted from one or two monuments matched by hand. It also shows the offset from a calculated corner, lists shots near where you stand with directions, and exports CSV and PDF.
- **Daily field notes (construction layout).** A daily record of what was staked out, typed straight on a field book page. One page per day per job: crew, weather, control and plans at the top, then a line for each piece of work (time, what, how many, where and how it was marked). The time goes in by itself, a new line appears as each is used, and quantities and hours on site add themselves up. Crew, instrument and plans carry over from the last page, and what was left to do shows at the top of the next one. Copy the day as a text report or save it as a PDF. In `js/layout.js` and `js/layout-view.js`.
- **Topographical daily field notes.** The same kind of live page for a topo day: crew, weather and instruments, optional setup residuals, a line for each task performed with its point numbers (`1001-1085`, `1001-85`, `1090, 1200-1210`, or `85 shots`). There's a Notes space for anything else. Shots are counted, the next free point number is worked out, and new lines can be tagged with the phone's location. Notes from the older time-stamped log are listed under the page. Both kinds are described in `SHEETS` in `js/layout.js`.
- **Save PDF.** Construction layout notes, traverses, level runs, sewer measure downs, control ties, topographical daily field notes and the points list each have a Save PDF button. Pick the paper:
  - Letter (8½ × 11 in).
  - Field book page (4⅞ × 7¼ in), sized to fit inside an engineer's field book.
  - Field book page centered on Letter with cut marks, for printers that can't feed small paper.

  Every page has an empty box in the outer top corner for a handwritten page number. Pages are laid out for two-sided printing: the wider margin and the box swap sides on the back of each sheet, and a lined notes page can be added so the last sheet has a back. Print at actual size (100%), flip on the long edge. The PDF is made in the browser (`js/pdf.js`, `js/sheet.js`, `js/reports.js`), with no library and no network.

Angles can be typed as `45.3015` (DDD.MMSS), `45 30 15` or `45°30'15"`, and bearings as `N45.3015E`.

- **Works offline.** After the first visit, the app opens with no signal (an *Offline* tag shows in the header). `sw.js` is a service worker that asks the network first and falls back to the copy saved on the device, so with signal you always get the newest version and never need a hard refresh. If a new version is deployed while the app is open, a bar offers to reload. When you add a file under `js/` or `css/`, add it to `ASSETS` in `sw.js`; `tests/offline.test.mjs` fails until you do.

## Security
Survey Sam has no server. Jobs, points and photos stay in the browser on each device, and Drive backup goes to the signed-in person's own Google Drive (scope `drive.file`, so the app only sees files it made or that the person picked).
- **Content security policy.** `index.html` has a CSP meta tag (GitHub Pages can't send headers). Scripts load only from this site and Google's sign-in and Drive picker hosts, with no inline script, so injected HTML can't run code. If you add a new outside service, add its host to the tag; `tests/security.test.mjs` checks the hosts the code names are allowed.
- **Escaping.** Anything from a job, a backup file or an imported file goes into a screen through `esc()`, ids included, because a backup file from someone else can hold anything. The same test fails on `data-id="${x.id}"` without `esc()`.
- **Restored photos** are always stored as images, whatever type the backup file claims.
- **Public keys.** The Google client ID and API key in `js/cloud-config.js` are public values. Keep the API key restricted in Google Cloud to the Picker API and this site.

## Brand assets
The approved brand package is in `brand/` exactly as supplied, with its own `README.txt` and `CLAUDE-INSTRUCTIONS.md`, and they are the authority for the brand: don't redraw, recolor or crop them. The app serves smaller copies from `img/`, made from them by resizing only:
- `img/logo-480.png`, `img/logo-960.png`: the transparent logo in the header (44px tall on phones, 64px on tablets, 96px on desktop) (from `surveysam-logo-transparent.png`).
- `img/icon-96.png`: the compass icon that replaces it on screens narrower than 340 px.
- `img/banner.webp`: the supplied web copy of the green topographic logo, on the loading screen and in this README.
- `img/icon-192.png`, `img/icon-512.png`: the supplied PWA icons. `img/icon-maskable-512.png` and `img/apple-touch-icon.png` are the same icon centered on the header green (`#10231c`), so Android and iOS have a background to crop.
- `favicon.ico`: the supplied favicon.

Add any new file under `img/` to `ASSETS` in `sw.js`.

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
