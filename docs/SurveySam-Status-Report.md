# SurveySam Development Status Report

| | |
|---|---|
| **Report date** | 2026-12-14 |
| **Application version** | No version number exists. `package.json` has no `version` field, and the service worker cache name (`survey-buddy-v1`) is a fixed label, not a release number. This report describes `main` at commit `2235183` (merge of PR #34). |
| **Live site** | https://maverick18-ai.github.io/Survey-Sam/ (the path is case-sensitive) |
| **Repository** | github.com/Maverick18-AI/Survey-Sam, branch `main` |
| **Prepared by** | Claude (primary developer), from a read of the code on `main` |
| **Audience** | ChatGPT planning workspace: feature planning, UI/UX, prompt writing, independent math checks, bug finding and testing |

### Status labels used in this report

| Label | Meaning |
|---|---|
| **Implemented** | In the code on `main`, wired into the app, and covered by tests or the math audit. |
| **Partial** | Works, but part of the intended scope is missing. The gap is named. |
| **Planned** | Not in the code. Comes from the project's history (see section 9). |
| **Unverified** | In the code, but not checked for this report on a real device or the live site. |

### How to update this report

Section numbers (1 to 10) and sub-section numbers (2.1, 2.2 and so on) are stable. Add new items at the end of a section rather than renumbering, edit status labels in place, and add a line to the **Changelog** at the bottom with the date, commit and what changed. To refresh the facts, run the commands in section 8.1 on the latest `main`.

---

## 1. Project overview

### 1.1 Current development status

SurveySam is a working, deployed web app used by one person (Nick) in the field and at a desk. Every tool from the original plan is built, plus curves, grade staking, data collector import, GPS tags, offline mode, Google Drive backup and PDF output. As of this report there are **no open pull requests and no open GitHub issues**. All 34 PRs are merged.

Guiding priority, set by Nick: **the app is a useful tool first, with notes and reports second.** It opens straight to a tools grid, and work saves without making a job first.

### 1.2 Technology stack

| Layer | What is used |
|---|---|
| Language | Plain JavaScript (ES modules), HTML, CSS |
| Framework | None |
| Build step | None. Files are served as written. |
| Dependencies | None at runtime. `package.json` only defines `npm test`. |
| Fonts | Google Fonts: Barlow, Barlow Condensed, IBM Plex Mono (cached by the service worker after first load) |
| PDF output | Written by the app itself (`js/pdf.js`), no library |
| Storage | Browser `localStorage` (jobs) and IndexedDB (photos) |
| Cloud | Google Drive REST API from the browser, `drive.file` scope, Google sign-in token. No server. |
| Tests | Node's built-in test runner (`node --test`) |
| Math audit | Python 3 with `mpmath` (`audit/verify.py`), 50-digit arithmetic |
| Hosting | GitHub Pages from `main`, repository root |

### 1.3 Architecture overview

- **Single page app with hash routes.** `index.html` loads `js/app.js` (the shell, about 2,000 lines) and `js/offline.js`. Screens are chosen by the URL hash. The route list is `VIEWS` in `js/app.js`: `jobs, job (home), traverse, level, sewer, notes, ties, photos, cogo, points, pipes, curves, grade, import`.
- **Pure math modules, no page code.** Each calculation lives in its own module that runs in Node for testing: `angles.js`, `cogo.js`, `traverse.js`, `lsq.js`, `level.js`, `stadia.js`, `sewer.js`, `curves.js`, `grade.js`, `notes.js`, `geo.js`, `collector.js`, `num.js`, `tile-order.js`, `bundle.js`, `gdrive.js`.
- **Screens.** Older screens are functions inside `app.js` (`viewTraverse`, `viewLevel`, `viewSewer`, `viewCogo`, `viewPoints`, `viewNotes`, `viewTies`, `viewPhotos`, `viewJob`, `viewJobs`). Newer screens are separate files that inject their own CSS: `pipes-view.js`, `curves-view.js`, `grade-view.js`, `import-view.js`, `backup-view.js`.
- **Reports.** `reports.js` builds a plain-data report for each tool, `sheet.js` lays it out on Letter or field book paper, and `pdf.js` writes the PDF bytes.
- **Storage.** `store.js` (jobs in `localStorage`), `photos.js` (IndexedDB), `bundle.js` (backup files with photos), `gdrive.js` plus `backup-view.js` (Drive backup).
- **Offline.** `sw.js` is a network-first service worker with a precache list (`ASSETS`).

### 1.4 Hosting and deployment status

| Item | Status |
|---|---|
| GitHub Pages, `main` branch, root | **Implemented.** Live at the URL above. |
| Deploy process | Merging a PR to `main` deploys to the live site. There is no staging site and no CI workflow (no `.github/` folder). |
| Installable app (PWA) | **Implemented.** `manifest.webmanifest` with icons, standalone display, theme `#10231c`. Can be installed on PC (Chrome/Edge), iPhone (Add to Home Screen) and Android. |
| Works offline | **Implemented.** See 2.14. |
| Live site checks from the cloud | Not possible. The development environment's network blocks `*.github.io`, so live-site checks use Nick's computer or local serving of `main`. |

---

## 2. Complete feature inventory

The home screen ("Tools") shows these tiles in this default order: Traverse, Level run, Sewer measure down, COGO, Curves, Points, Field notes, Control ties, Site photos, Grade and cut/fill. Pipe sizes and types sits in a separate **Reference** section below the tools. A **Recent work** list and the optional job name/number panel follow.

### 2.1 Jobs and Quick work — Implemented

- Every tool works without creating a job. Work goes into a built-in **Quick work** workspace (job id `quick`).
- Optional jobs group work. Each job has its own settings: units (feet or meters), direction mode (bearings or azimuths), decimals shown on seconds, and coordinate decimals.
- A job holds: points, traverses, level runs, sewer sheets, grade sheets, field notes, control ties and photo records.
- An example job is created on first run.
- **Limitation:** single user per browser. No sharing or multi-user features (by design, see 10.2).

### 2.2 Traverse calculator — Implemented

- Closed loop or connecting traverse.
- Entry methods: interior angles (with clockwise / counterclockwise direction), angles right (from a backsight direction), or a bearing/azimuth per course.
- Shows the unadjusted courses as measured, angular misclosure and balancing, linear misclosure, error direction, precision ratio (1:N), area (sq ft and acres, or m² and hectares) for loops, and a plan sketch.
- Adjustment choice: **least squares** (default), **compass rule (Bowditch)**, or **none**.
- Least squares shows residuals, standard error of unit weight, a chi-square test and coordinate standard deviations, with editable angle and distance standard errors and ppm.
- Optional closing angle for angles right (loop or connecting) gives an angular check.
- Outputs: adjusted coordinates saved to Points, CSV, copyable text report, Print, Save PDF.
- Warnings for an angular misclosure over 1°, with a special message when the angles look like exterior angles (720° too much).
- **Limitations:** a loop entered as clockwise when it was run counterclockwise gives a mirror image that still closes perfectly; the app cannot detect this, and a note asks the user to check the sketch. No grid/ground scale factor.

### 2.3 COGO calculators — Implemented

Tabs: **Inverse**, **Point by direction** (forward), **Intersection** (direction–direction, distance–distance, direction–distance), **Angle converter**, **Stadia distance**.

- Typing a saved point number fills its coordinates. Results can be saved as new points.
- Angle converter has two modes: **Bearing ↔ Azimuth** (default; either way, all four quadrants, due directions, back bearing and back azimuth, and the quadrant rule shown) and **Angle formats** (DMS, decimal degrees, DDD.MMSS).
- Stadia tab: distance from top and bottom hair readings, with a vertical or zenith angle and an optional rod point elevation, plus reading tips.
- **Limitation:** COGO results have no PDF or CSV export (the stadia tab included).

### 2.4 Points list — Implemented

- Points per job (name, N, E, Z, description). Add and delete points by hand. Traverse and COGO results can be saved here.
- CSV download (PNEZD) and Save PDF.
- "Import a file" opens the data collector import (2.12).
- **Limitation:** no area or closure computed directly from a list of points (see 9).

### 2.5 Level run — Implemented

- Differential leveling book by the height of instrument method: BS, FS and IS (side shot) rows, turning points, closing point.
- Closed loop or benchmark to benchmark.
- Arithmetic check (ΣBS − ΣFS = rise).
- Misclosure against the known elevation, allowable misclosure by survey order (FGCS 1984 loop limits, or a custom constant), pass/fail.
- Adjustment spread by setups, or none.
- Optional **stadia hairs** per reading: sight lengths, BS/FS balance per setup and cumulative against FGCS limits, middle-hair check, and run length from stadia when no length is entered.
- Outputs: CSV, copyable report, Print, Save PDF. In field book mode the PDF looks like a hand-kept level book: readings on the left page, adjusted elevation and description on the facing right page, line for line.
- **Limitations:** no curvature and refraction correction; no forward/backward section comparison (only loop closure limits apply); adjustment is by number of setups, not by distance.

### 2.6 Sewer measure down sheet — Implemented

- Structures with a type, a measure down entry first, then pipe measure downs, then rim elevation and notes (Nick's requested order).
- Structure types, storm first: SMH Storm manhole, DMH Drainage manhole, CB Catch basin, IN Inlet, BH Beehive, EW Outfall / end section, SAN Sanitary manhole, CMH Combined manhole, OT Other. The sheet's system label (for example "Storm and sanitary") comes from the structure types on it. There is no sheet-wide system selector.
- Measure downs in decimal feet, meters, or feet and inches (`6'5"`, `6' 5 1/2"`, `6-5`, `5"` and more). Shown back as feet-inches to the nearest 1/8".
- Inverts (rim − measure down), sump, structure depth, low invert.
- Pipe runs: when a pipe at A names B and B has a pipe pointing back to A, it gives fall, slope and flow direction. Length can be typed or come from saved point coordinates. Missing links are explained.
- Rim elevation can come from a saved point when the field is blank.
- Outputs: CSV, copyable sheet, Print, Save PDF.
- Old sheets with a plain "MH" type are migrated on load.

### 2.7 Curves — Partial

- **Horizontal (simple circular) curve:** solve from radius, degree of curve (arc or chord, feet jobs only), tangent, length, or other known parts with Δ. Gives T, L, LC, E, M, PC and PT stations, a stakeout table at a station interval with deflections and chords, and coordinates when the PI and back tangent are given. Plan sketch.
- **Vertical curve (equal tangent):** elevations and grades at stations, high or low point, K and middle ordinate. Profile sketch.
- Save PDF.
- **Partial because:** no spiral curves, no compound or reverse curves, and no unequal-tangent vertical curves. No CSV.

### 2.8 Grade and cut/fill staking — Implemented

- Design grade from a single grade (elevation, station, %) or a profile of points (straight grades between them, no extrapolation).
- Shots entered as elevations or as rod readings with an HI (from a benchmark and backsight).
- Offset stakes (`10 L`, `12.5 RT` and so on) carry the cut or fill to the design point they reference.
- Cut/fill from ground, top of hub, or a mark on the lath. Rounding to 0.01 ft, 0.1 ft, feet and inches, or 0.001 / 0.01 m.
- Lath previews (STA, offset, TO CL, grade elevation, C/F, FR TOH) and Save PDF.
- **Limitation:** no CSV export.

### 2.9 Field notes — Implemented

- Time-stamped log with quick tags (Weather, Crew, Instrument, Found, Set, Benchmark, Backsight, Issue) and optional GPS tag.
- Copy all notes, download as text, Save PDF.

### 2.10 Control ties — Implemented

- Control points with mark type, N/E/Z, location, notes, optional GPS position and a list of ties (object, distance, direction).
- Tie sketch drawn from the ties.
- Copy tie sheet, Print, Save PDF.

### 2.11 Site photos — Implemented

- "Take photo" opens the rear camera; "Choose photos" opens the library (several at once).
- Photos are resized to 1600 px (JPEG 0.85) with a 320 px thumbnail, and stored in IndexedDB. The job keeps the caption, tag and time.
- Camera photos can carry a GPS tag. Photos from the library are not tagged.
- Photos are included in backup files and Drive backups (2.15).
- **Unverified:** camera and library behavior was confirmed in conversation for iPhone, but not re-tested for this report.

### 2.12 Data collector import — Partial

Points → Import a file. Parsing happens on the device; nothing is uploaded.

| Format | What is imported |
|---|---|
| CSV / TXT point files | Any column order (PNEZD, PENZD, NEZ and so on), comma, tab, space or semicolon, header row detected. User confirms columns in a preview. |
| Carlson SurvCE/SurvPC `.rw5` | Stored points, GPS grid points, side shots reduced from setup, backsight, HI and HR. A chain of TR shots can become an angles-right traverse. Shots to stored points are listed as checks and never overwrite. |
| Trimble JobXML `.jxl` | Reduced grid points, skipping deleted ones. Meters converted to US survey or international feet, user's choice. |
| Leica GSI-8 / GSI-16 | Points (words 81/82/83) and digital level readings (331/332/333) as a level run. |

- **Partial because:** JobXML total station shots are not turned into a traverse (offered, not built). Nick uses a Trimble TSC5 with Trimble Access; parsers were built from public format notes and sample files, not yet from a real file from his collector (**Unverified** against real field data).

### 2.13 GPS location tags and Maps links — Implemented

- Notes, photos and control points can be tagged with the phone's location (accuracy shown, flagged as rough over 30 m), or a typed latitude/longitude (decimal, DMS, degrees-decimal minutes).
- "Open in Maps" and driving directions links (Google Maps).
- Phone GPS is always labeled approximate, for finding a point again, not for locating it.

### 2.14 Offline mode — Implemented

- After the first visit the app opens with no signal, and an *Offline* tag shows.
- Network first: with signal the newest version always loads, so no hard refresh is needed. A bar offers to reload if a new version deploys while the app is open.

### 2.15 Backup and restore — Implemented

- **Backup file:** a JSON file of all jobs plus a `photoData` map of base64 JPEGs, so one file restores everything. Older job-only backups still restore.
- **Google Drive backup:** sign in with Google, back up now, or back up automatically 30 seconds after a change while signed in. One snapshot per device per day, newest 60 kept. Photos are uploaded once each. Restore merges jobs by id.
- Nick confirmed Drive backup works on the live site (2026-12-14).
- **Limitation:** the Google OAuth app is in testing mode, so only Google accounts listed as test users can sign in. Backup is not live sync between devices.

### 2.16 PDF reports — Implemented

- Save PDF on: Traverse, Level run, Sewer measure down, Grade, Control ties, Field notes, Points, Curves.
- Paper choices: Letter (8½ × 11 in); field book page (4⅞ × 7¼ in); field book page centered on Letter with cut marks.
- Built for duplex printing: a blank box in the outer top corner for a handwritten page number (mirrored on the back), wider binding margin that swaps sides, optional lined notes page so the last sheet has a back.
- Print at 100%, flip on the long edge.
- **Unverified:** printed output on Nick's printer and field book paper.

### 2.17 Pipe sizes and types reference — Implemented

- Reference screen (route `#pipes`) with common pipe materials (PVC, DIP, RCP, VCP, HDPE, CMP, steel and others), to-scale cross-sections, pipe shapes, locate paint colors and abbreviations, with source citations in `js/pipes.js`.
- VCP, HDPE and CMP outside diameters are maker values, not set by ASTM/AASHTO, and the screen says so.

### 2.18 Home screen tile reordering — Implemented

- "Edit order" lets the user drag tiles by a handle or use up/down arrows, with Reset to default. The order is saved per device. Tools added later slot in next to the tile they follow by default.

### 2.19 Branding and app shell — Implemented

- Approved SurveySam logo in the header, compass icon on screens narrower than 340 px, banner on the loading screen, favicon and PWA icons. See 3.6.

### 2.20 Exports not available — Planned or not started

- No DXF, CAD or survey-software export (only CSV, text and PDF).
- No PDF/CSV for COGO or the stadia tab; no CSV for grade or curves.

---

## 3. Design system

All tokens are CSS custom properties in `:root` in `css/app.css`. **New UI must use these tokens**, not new hard-coded colors.

### 3.1 Color palette (light theme)

| Token | Hex | Use |
|---|---|---|
| `--bg` | `#eef2f0` | Page background |
| `--surface` | `#ffffff` | Cards, panels |
| `--surface-2` | `#f6f8f7` | Secondary surfaces |
| `--ink` | `#13201b` | Main text |
| `--muted` | `#55655e` | Secondary text |
| `--line` | `#cdd8d3` | Borders |
| `--accent` | `#c8460f` | Flagging orange: buttons, header bottom strip (white text 4.8:1) |
| `--accent-ink` | `#ffffff` | Text on orange |
| `--accent-soft` | `#fde6d9` | Icon plates, soft fills |
| `--accent-text` | `#a8380a` | Small orange text on light grounds |
| `--accent-deep` | `#8f2f08` | Pressed edge of orange buttons |
| `--band` | `#10231c` | Header and home band (dark instrument green). Also manifest theme and background color. |
| `--band-2` | `#183229` | Secondary band color |
| `--band-ink` | `#eef5f1` | Text on the band |
| `--band-muted` | `#a9c1b7` | Muted text on the band |
| `--band-accent` | `#ff7a3d` | Bright orange: tool card borders (Nick asked for this brighter orange, not `--accent`) |
| `--good` / `--good-soft` | `#1f7a4d` / `#dcf1e5` | Pass, fill |
| `--warn` / `--warn-soft` | `#9a6400` / `#fbefcf` | Warnings |
| `--bad` / `--bad-soft` | `#b3261e` / `#f9dedc` | Errors, fail, cut |
| `--focus` | `#1b6fd1` | Focus ring |
| `--paper` / `--paper-ink` | `#fffdf4` / `#1d2a24` | Paper-style areas |

### 3.2 Dark theme

Follows the device setting (`prefers-color-scheme: dark`). Main overrides: `--bg #0d1412`, `--surface #16201d`, `--surface-2 #1c2824`, `--ink #e6efeb`, `--muted #9db0a8`, `--line #2c3b36`, `--accent #ff7a3d`, `--accent-ink #1a0d06`, `--accent-text #ff9a66`, `--band #08100d`, `--band-2 #12201b`. The CSS also supports `data-theme="light"` / `"dark"` on the root element, but **no in-app toggle sets it** (Partial).

### 3.3 Typography

| Token | Font stack | Use |
|---|---|---|
| `--f-display` | Barlow Condensed (600, 700), Arial Narrow, system-ui | Headings, tool titles |
| `--f-body` | Barlow (400–700), system-ui, -apple-system, Segoe UI | Body text, 16 px base, line height 1.45 |
| `--f-data` | IBM Plex Mono (400, 500), ui-monospace, Menlo, Consolas | Numbers, coordinates, readings |

Text style rules set by Nick: **tool titles and headers in ALL CAPS** (done in CSS on `h1`, `.eyebrow`, `.tool .title`), **subtext in Title Case** (the `titleCase` helper in `viewJob`, which keeps abbreviations like CSV).

### 3.4 Layout conventions and reusable components

- `.wrap` max width 1180 px with safe-area padding (iPhone notch).
- `.split`: one column on phones; inputs and sticky results side by side at 980 px and wider.
- Grids: `.grid2`, `.grid3`, `.tools` (home tiles), `.cards`, `.metrics`.
- Components: `.card`, `.tool` (home tile with `.ico` plate and orange border), `.panel`, `.seg` (segmented buttons), `.tabs`, `.pill` (good / warn / bad), `.tag`, `.metric` and `.metric.hero`, `.notice` and `.notice.err`, `.toast`, `.entry` tables for field entry, buttons `.primary`, `.ghost`, `.danger`, `.icon-btn`, `.eyebrow` labels, `.hint`, `.muted`.
- Shared dialogs in `app.js`: Save PDF paper picker, copy-text fallback, toast messages.
- Icons are inline SVG (`icons` object in `app.js`, plus `pipesIcon`, `curvesIcon`, `gradeIcon` in their view files). The sewer icon is a manhole cover seen from above.
- The home band has a contour background (`css/contours.svg`).

### 3.5 Responsive behavior

| Width | Behavior |
|---|---|
| under 340 px | Header shows the compass icon (40 px) instead of the full logo |
| up to 520 px | Home tiles in 2 columns, stacked icon over title; 3-column grids become 2 |
| 600 px and up | Header logo 64 px tall |
| 980 px and up | Header logo 96 px tall (header about 112 px); input and results side by side |
| Print | Header band and home band hidden |

Reduced-motion preference is respected. Contrast is aimed at WCAG AA or better for outdoor use.

### 3.6 Branding implementation

- Approved logo: compass with a white triangular monument, white "Survey", orange "Sam", tagline "SURVEYING. SIMPLIFIED." It must be **used as supplied: never redrawn, recolored or reinterpreted.**
- The supplied package is in `brand/` exactly as received, with `README.txt` and `CLAUDE-INSTRUCTIONS.md`, which are the authority for brand use.
- Served copies in `img/`, made by resizing only: `logo-480.png` and `logo-960.png` (header, transparent), `icon-96.png` (small screens), `banner.webp` (loading screen and README), `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` and `apple-touch-icon.png` (on `#10231c`), plus `favicon.ico`.
- Alt text: "SurveySam — Surveying. Simplified."
- The transparent logo only works on the dark green band. There is no light-background logo. The favicon's white triangle is hard to see on light browser tabs.

---

## 4. Surveying calculations

All math modules are pure functions, covered by unit tests and by the independent 50-digit audit (section 8). Internally all angles are decimal degrees, azimuths clockwise from north, 0 to 360.

### 4.1 Angles and directions (`js/angles.js`) — Implemented

- Angle input: `45.3015` (DDD.MMSS), `45 30 15`, `45-30-15`, `45°30'15"`, `45d30m15s`, `45.5d` (decimal). Minutes and seconds must be under 60.
- Bearing input: `N45.3015E`, `N 45 30 15 E`, `S 12°05'00" W`, and due directions (`N`, `E`, `DUE WEST`).
- A direction field accepts either a bearing (starts with a letter) or an azimuth, whatever the job setting.
- Bearing to azimuth: NE = bearing, SE = 180° − bearing, SW = 180° + bearing, NW = 360° − bearing.
- Output: DMS with chosen seconds decimals and carry (59.6" never shows as 60"), never `-0°00'00"` and never `360°00'00"`.

### 4.2 COGO (`js/cogo.js`) — Implemented

- Inverse: ΔN, ΔE, distance = √(ΔN² + ΔE²), azimuth = atan2(ΔE, ΔN).
- Forward: N = N₀ + D cos Az, E = E₀ + D sin Az.
- Direction–direction intersection: line–line solution, none if parallel.
- Distance–distance: circle–circle, 0, 1 or 2 points labeled left/right of A→B.
- Direction–distance: line–circle, 0, 1 or 2 points ordered along the line.
- Area: coordinate (shoelace) method.

### 4.3 Traverse (`js/traverse.js`) — Implemented

- Interior angles: expected sum (n − 2)·180°, misclosure spread equally (optional). Azimuths carried by Az(i) = Az(i−1) + 180° ± angle (sign by clockwise or counterclockwise).
- Angles right: Az = backsight Az + angle, then Az(i) = Az(i−1) + 180° + angle. Optional closing angle gives the angular misclosure, spread as (k + 1)·correction on course k.
- Latitudes and departures: L = D cos Az, Dep = D sin Az.
- Linear misclosure √(eN² + eE²), precision = perimeter / misclosure.
- Compass rule: correction to each course proportional to its length over the perimeter.
- Area for loops (sq ft and acres, or m² and hectares).

### 4.4 Least squares traverse (`js/lsq.js`) — Implemented

- Parametric (observation equation) method, Gauss–Newton iteration (up to 25 iterations), following Ghilani, *Adjustment Computations*, ch. 15–16.
- Weights: angle and direction σ in seconds (default 5"); distance σ = √(c² + (ppm·d/10⁶)²), defaults c = 0.01 ft or 0.003 m and 3 ppm.
- Datum: the start point is held; a connecting traverse's end point is held; an interior-angle loop holds the first course bearing.
- Outputs: residuals, standard error of unit weight, chi-square test (Wilson–Hilferty approximation), coordinate standard deviations.

### 4.5 Leveling (`js/level.js`) — Implemented

- HI = elevation + BS; elevation = HI − FS (or − IS).
- Arithmetic check: ΣBS − ΣFS = end − start.
- Allowable misclosure = k·√K mm, K = run length in km. FGCS 1984 **loop** limits: first order class I 4 mm, class II 5 mm; second order class I 6 mm, class II 8 mm; third order 12 mm. Custom: constant per √mile (feet) or mm per √km (meters).
- Adjustment: correction = −misclosure × (setup number / total setups). Side shots take the correction of the setup they came from.

### 4.6 Stadia (`js/stadia.js`) — Implemented

- s = |top − bottom|; H = K·s·cos²α + C·cos α; V = ½·K·s·sin 2α + C·sin α. α is the vertical angle (zenith z gives α = 90° − z). Defaults K = 100, C = 0.
- Middle-hair check: within 0.01 ft or 0.003 m of the mean of the top and bottom hairs.
- Level sight balance (FGCS 1984, meters, per setup / cumulative / longest sight): first class I 2 / 4 / 50, first class II 5 / 10 / 60, second class I 5 / 10 / 60, second class II 10 / 10 / 70, third 10 / 10 / 90.
- **Unverified:** the balance limits came from a hard-to-read scan of the FGCS standard; Nick was asked to look them over.

### 4.7 Sewer (`js/sewer.js`) — Implemented

- Invert = rim − measure down. Depth = largest measure down (pipes and sump). Low invert = smallest invert.
- Slope = |invert A − invert B| / length; flow runs from the higher invert to the lower.
- Feet-inches parsing as in 2.6. A bare `6 1/2` is refused as ambiguous; negative measure downs are refused.

### 4.8 Curves (`js/curves.js`) — Implemented within the scope in 2.7

- Horizontal: T = R tan(Δ/2), L = R·Δ (radians), LC = 2R sin(Δ/2), E = R(sec(Δ/2) − 1), M = R(1 − cos(Δ/2)). Degree of curve (100 ft): arc D = 18000/(πR); chord sin(D/2) = 50/R. PC = PI − T, PT = PC + L. Deflection to arc length l: δ = l/(2R) radians, chord = 2R sin δ.
- Vertical (equal tangent): y = y_PVC + g₁x + (g₂ − g₁)x²/(2L); grade = g₁ + (g₂ − g₁)x/L; turning point at x = −g₁L/(g₂ − g₁); K = L/|A|; middle ordinate e = A·L/800.
- Stations: 100 ft on feet jobs (12+34.56), 1000 m on metric jobs (1+234.567).

### 4.9 Grade (`js/grade.js`) — Implemented

- Sign rule: cut/fill = design − shot elevation. Positive = FILL, negative = CUT. Rod mode: grade rod = HI − design; cut/fill = rod − grade rod.
- Elevation differences are snapped to 1e-9 before rounding (the audit found 0.005 ft showing as ON GRADE from binary noise).
- Stations: 100 ft (1+25.50) or 1000 m (0+025.500).

### 4.10 Control ties and GPS (`js/notes.js`, `js/geo.js`) — Implemented

- Tie sketch positions from each tie's distance and direction.
- GPS: lat/long to 6 decimals (about 0.1 m); accuracy in m or ft; rough above 30 m.

### 4.11 Data collector reductions (`js/collector.js`) — Implemented

- RW5 side shots reduced from setup, backsight, HI and HR. US survey foot = 1200/3937 m; international foot = 0.3048 m.

### 4.12 Units, precision and rounding

- Units are per job: feet or meters. Directions: bearings or azimuths. Seconds decimals and coordinate decimals (default 3) are per job.
- **Display rounding is half away from zero** through `js/num.js` `fixed()` and `signed()`, never JavaScript's `toFixed()` (which rounds the binary value, so 2.675 would show 2.67). Values are first cut to 15 significant digits, then rounded: 2.675 → 2.68, −0.0025 → −0.003. "−0.000" is never shown. Signed values show `+0.012`.
- Calculations use full double precision; rounding is only for display.

### 4.13 Assumptions and limitations

- Plane coordinates only. No state plane / geodetic conversion, no grid-to-ground combined scale factor, no elevation factor.
- No curvature and refraction correction in leveling or stadia.
- Horizontal curves are simple circular only; vertical curves are equal-tangent only.
- Traverse direction of travel (clockwise / counterclockwise) for interior angles must be set correctly; a wrong choice gives a mirror image that closes.
- Phone GPS is approximate and labeled so.

---

## 5. Data management

### 5.1 Import formats — Implemented

CSV/TXT point files, Carlson `.rw5`, Trimble JobXML `.jxl`, Leica GSI-8/16 (2.12). Restore from a backup JSON file or from Google Drive (2.15). Sample files are in `tests/samples/`.

### 5.2 Export formats — Implemented

| Format | Where |
|---|---|
| CSV | Traverse (adjusted points, PNEZD), Level run, Sewer sheet, Points (PNEZD) |
| Text | Copy report buttons (traverse, level, sewer, ties, notes); field notes download as `.txt` |
| PDF | Traverse, Level, Sewer, Grade, Control ties, Field notes, Points, Curves |
| JPEG | Single photo download |
| JSON | Backup file (jobs plus embedded photos) |

### 5.3 Data structure overview

There is no database server. Data is one JSON object in the browser:

```
{ version: 1, jobs: [Job, ...], ui: { jobId, view, tileOrder, cogo, curves, ... } }

Job = {
  id, name, client, created, quick?, example?,
  units: 'ft' | 'm', dirMode: 'bearing' | 'azimuth', secDecimals, coordDecimals,
  points:    [{ name, n, e, z, desc }],
  traverses: [{ id, name, kind, method, rows: [{ to, angle, dir, dist }], adjust, ... }],
  levels:    [{ id, name, kind, startElev, rows: [{ sta, bs, fs, is, desc, ... }], order, ... }],
  sewers:    [{ id, name, structures: [{ id, name, type, rim, sump, notes, pipes: [...] }] }],
  grades:    [ grade sheets ],
  notes:     [{ id, time, text, tag, geo? }],
  ties:      [{ id, name, mark, n, e, z, location, notes, geo?, ties: [{ object, dist, dir }] }],
  photos:    [{ id, caption, tag, time, geo? }]   // image bytes live in IndexedDB
}
```

Typed values are kept as the user typed them (strings) and parsed when computed.

### 5.4 Where user data is stored

| Data | Store | Key or name |
|---|---|---|
| Jobs and UI state | `localStorage` | `surveybuddy.v1` |
| Backup settings (device name, auto backup on/off, short-lived Google sign-in token and its expiry) | `localStorage` | `surveybuddy.cloud` |
| Photos (full and thumbnail) | IndexedDB | `surveybuddy-photos` |
| App files for offline | Cache Storage | `survey-buddy-v1`, `survey-buddy-fonts-v1` |
| Drive backups | Google Drive | folder `Survey Buddy backup/` with `jobs YYYY-MM-DD <device>.json` and `photos/<id>.jpg`, `<id>.thumb.jpg` |

These names still say "Survey Buddy" **on purpose** (see 10.2). If storage is blocked (private window), the app warns and keeps work in memory only.

### 5.5 Authentication

- **No app login.** The app is single-user and has no accounts.
- **Google sign-in is used only for Drive backup**, with the `drive.file` scope, so the app sees only files it created. Tokens are short-lived and kept on the device.
- A Google OAuth client ID is built into the app (a public identifier, not a secret). Each device can also paste its own.

### 5.6 Project saving and loading

- Changes save automatically to `localStorage` about 250 ms after typing stops.
- Switching jobs is on the Jobs screen. Backup file save and restore, and Drive backup and restore, are also on the Jobs screen (plus a cloud button in the header).
- Restore merges by job id: a job with the same id is replaced, others are added.

---

## 6. Current issues

### 6.1 Known bugs

No known open bugs as of this report. There are no open GitHub issues. On `main` today, 149 of 149 tests pass and 36,417 of 36,417 audit checks pass.

### 6.2 Incomplete features

- Curves: no spirals, compound or reverse curves, or unequal-tangent vertical curves (Partial).
- Import: no JobXML total station shots to traverse (Partial).
- Exports: no DXF/CAD; no PDF/CSV for COGO or stadia; no CSV for grade or curves.
- No in-app light/dark switch (follows the device only).
- Drive photos are stored by id, not in per-job folders with readable names (offered, not answered).

### 6.3 Technical debt

- `js/app.js` is about 2,000 lines (140 KB) holding most screens. Newer screens use separate `*-view.js` files with their own CSS; older ones have not been split out.
- Each view file injects its own CSS rather than using `css/app.css`.
- Unused leftovers: the `.soon` CSS class and the `icons.soon` icon.
- Two `formatStation` functions exist (`grade.js` and `curves.js`); `reports.js` imports the curves one as `curveStation`.
- No CI. Tests run by hand before merges.
- No version number (see header).
- `artifact.html` is a preview copy of the page used for a Claude artifact preview; the live site uses `index.html`.

### 6.4 Performance concerns

- `localStorage` holds roughly 5 MB per site. Photos are kept out of it (IndexedDB), but very large jobs could approach the limit. **Unverified:** not load-tested.
- Backup files embed photos as base64, which makes them about a third larger than the images.
- Google Fonts are loaded from the network on the first visit; offline before that, system fonts are used.

### 6.5 Areas requiring additional testing

- Real data collector files from Nick's Trimble TSC5 (JobXML and CSV exports).
- Printed PDFs on field book paper, duplex alignment.
- iPhone and Android: camera, GPS permission prompts, installed-app (standalone) behavior, offline after install.
- Drive backup and restore across two devices.
- FGCS stadia balance limits (see 4.6).
- Large jobs (hundreds of points, many photos).

---

## 7. Development history

Dates are 2026. PR numbers are GitHub pull requests on the repository.

### 7.1 Major features added

| Date | PR | Change |
|---|---|---|
| Dec 2–3 | (initial commits) | Jobs, traverse (compass rule), COGO, points, level runs (HI, FGCS), sewer measure downs, field notes, control ties, site photos. Tools-first home with Quick work. |
| Dec 5 | #1 | Full math audit and `audit/verify.py` |
| Dec 10 | #3 | Save PDF: Letter, field book, field book on Letter; level book layout |
| Dec 10 | #4 | Pipe sizes and types reference |
| Dec 10 | #5 | Traverse unadjusted results plus least squares adjustment |
| Dec 10 | #7 | Stadia distances and reading guidance |
| Dec 11 | #8 | Offline mode (service worker) |
| Dec 11 | #9 | GPS tags and Maps links |
| Dec 11 | #10 | Data collector import |
| Dec 11 | #12 | Grade and cut/fill staking |
| Dec 11 | #13 | Curve calculator |
| Dec 12 | #11, #19 | Google Drive backup; client ID built in |
| Dec 14 | #22 | Bearing ↔ azimuth converter |
| Dec 14 | #26 | Reorder home tiles |

### 7.2 Significant design changes

| Date | PR | Change |
|---|---|---|
| Dec 10 | #2 | Bold visual refresh: dark green header band, flagging orange, contour home band, icon plates |
| Dec 14 | #23 | Sewer sheet: measure down entry first, rim elevation below the pipes |
| Dec 14 | #24, #25 | ALL CAPS titles and headers, Title Case subtext; app renamed Survey Buddy → Survey Sam; orange card trim |
| Dec 14 | #27 | Card trim uses the brighter band orange |
| Dec 14 | #28 | Storm-first structure types replace the sheet-wide system selector |
| Dec 14 | #29 | Removed the Feet/Bearings readout chips from the home band |
| Dec 14 | #30 | New sewer icon (manhole cover seen from above) |
| Dec 14 | #31 | Pipe sizes moved to a Reference section |
| Dec 14 | #32, #33, #34 | Approved SurveySam logo, larger header logo on tablet and desktop, WebP banner and brand package |

### 7.3 Previously resolved bugs

| PR | Bug |
|---|---|
| #1 | Sewer `5"` read as 5 ft (invert 4.58 ft too low); negative measure downs accepted; ambiguous `6 1/2` accepted; first-order level limits used section values (3/4 mm) instead of loop values (4/5 mm); inconsistent rounding, `-0.000` and `360°00'00"` shown |
| #6 | Site stuck on "Loading…" after a merge dropped an import from `app.js` (added an import guard test) |
| #14 | Curves PDF and offline cache broken after a merge dropped two lines |
| #15 | Site stuck on Loading: grade and import wiring lost in merges |
| #16 | Added a route test so a merge that drops a screen is caught |
| #18 | Site stuck on Loading: backup import and `gdrive.js` precache lost in a merge |
| #20 | App would not load: duplicate `viewGrade` after a duplicate PR (#17) was merged (added a syntax test) |
| #21 | Wording said photos were device-only when they are in backups |
| (grade) | 0.005 ft cut/fill showed as ON GRADE from binary noise; fixed by snapping differences |

---

## 8. Testing

### 8.1 How to run

```
node --test tests/*.test.mjs        # unit and guard tests
pip install mpmath
python3 audit/verify.py              # independent 50-digit math audit, exits 1 on any mismatch
python3 audit/verify.py --seed 7     # a different random batch
```

### 8.2 Existing automated tests (149 tests in 20 files, all passing on 2026-12-14)

| File | Covers |
|---|---|
| `math.test.mjs` | Angles, COGO, traverse basics |
| `audit.test.mjs` | Hand-worked cases from the December audit |
| `bearing.test.mjs` | Bearing ↔ azimuth converter |
| `lsq.test.mjs` | Least squares traverse |
| `level.test.mjs` | Level reduction and allowable |
| `stadia.test.mjs` | Stadia distances, balance |
| `sewer.test.mjs` | Measure downs, inverts, pipe runs, structure types |
| `curves.test.mjs` | Horizontal and vertical curves, stations |
| `grade.test.mjs` | Grade sheets, cut/fill, lath text |
| `notes.test.mjs` | Notes text, tie geometry |
| `geo.test.mjs` | GPS records, lat/long parsing |
| `collector.test.mjs` | CSV, RW5, JobXML, GSI parsers with sample files |
| `pdf.test.mjs` | PDF writer and page layouts |
| `pipes.test.mjs` | Pipe reference data |
| `backup.test.mjs` | Backup bundles and Drive logic with a stand-in Drive |
| `tile-order.test.mjs` | Tile reordering |
| `imports.test.mjs` | Guard: every name used in `app.js` is imported |
| `routes.test.mjs` | Guard: every screen opened by a button or link is routed |
| `offline.test.mjs` | Guard: every `js/`, `css/` and `img/` file is in `sw.js` ASSETS |
| `syntax.test.mjs` | Guard: every JS file parses, no duplicate top-level functions |

### 8.3 Math audit

`audit/verify.py` does not reuse the app's code. It re-derives answers at 50 digits or with exact fractions, often by a different textbook method (double meridian distance for area, law of sines/cosines for intersections, summed deflections for traverses, finite-difference least squares), then runs the app's JavaScript on the same inputs and compares. On 2026-12-14: **36,417 checks passed, 0 failed**, across angles, COGO, traverse, least squares, leveling, stadia, curves, sewer, control ties, grade and display rounding.

### 8.4 Completed testing

- Unit tests and audit pass on `main` (this report).
- 2026-12-10: Playwright click-through of every tool at phone and desktop width with no JS errors or NaN/undefined on screen (before later features were added).
- Screenshots reviewed at phone, tablet and desktop for the logo and design changes (PRs #32–34).
- Nick confirmed Drive backup works on the live site.

### 8.5 Outstanding testing

See 6.5. A fresh full click-through of every screen on `main` after the December 14 changes has not been run for this report (**Unverified**).

### 8.6 Known edge cases (handled)

- Seconds that round to 60, azimuth 359°59'59.6" (shows as north), negative zero.
- Bearing exactly due N/E/S/W.
- Ambiguous feet-inches input, fractions like `11/16`, negative measure downs.
- Parallel lines and non-meeting circles in intersections (no result).
- Interior angles entered as exterior (720° warning).
- Half-filled level book (rows without readings are skipped); backsight with nothing after it is an error.
- Pipe runs where only one end names the other.
- Grade rounding at exactly half a unit.
- Blocked browser storage (private windows).
- Missing photo in IndexedDB returns a request object, so code checks `?.blob`.

---

## 9. Upcoming development

This list comes only from the project's history (conversations and notes); there are no open GitHub issues or open PRs. Nothing here has been started. Nick sets the order.

| Item | Source | Status |
|---|---|---|
| Stakeout sheets: pick points, a setup and a backsight, print angles and distances sized for the field book | Feature list offered Dec 11 (item 2, not yet picked) | Planned |
| Area and closure from a list of points, with a parcel plot | Feature list offered Dec 11 (item 4, not yet picked) | Planned |
| JobXML total station shots to a traverse | Offered during import work; waiting on a real `.jxl` from Nick's TSC5 | Planned |
| Drive photos in a folder per job with readable names | Offered Dec 14; Nick has not answered | Planned |
| Unequal-tangent vertical curves | Noted as not done in the curves work | Planned |
| CSV or PDF for the stadia tab | Offered Dec 14 | Planned |
| DXF or other drawing / survey-software export | Offered Dec 14 | Planned |
| More reference sheets in the Reference section | Noted when Reference was added (PR #31) | Planned |

---

## 10. Important context

### 10.1 Established development conventions

- **Merging a PR deploys to the live site.** There is no staging.
- **Merge PRs one at a time.** Back-to-back and hand merges have repeatedly dropped lines and broken the site (PRs #6, #14, #15, #18, #20).
- **Never recreate or merge a duplicate of a PR that is already merged.** A duplicate (#17) merged after #15 broke the app.
- After any merge, run `node --test tests/*.test.mjs` on `main`. The import, route, offline and syntax guards catch the usual merge slips.
- **Every new file under `js/`, `css/` or `img/` must be added to `ASSETS` in `sw.js`**; `tests/offline.test.mjs` fails until it is.
- A new screen needs its route in `VIEWS` and the view map in `app.js`; `tests/routes.test.mjs` checks this.
- After any math change, rerun `python3 audit/verify.py`.
- Display numbers through `fixed()` / `signed()` in `js/num.js`, never `toFixed()`.
- Keep math in pure modules (no page code) so Node can test them. New screens go in their own `*-view.js` file.
- Use the design tokens in `css/app.css` for new UI.
- Checks against a local server must block the service worker, or stale files are served.
- Claude writes all code; changes go through a branch and PR for Nick to merge.

### 10.2 Previous decisions to preserve

- Single user (Nick). No logins, accounts or sharing.
- Data stays on the device, with optional Google Drive backup (`drive.file` scope only).
- Tool first, notes and reports second. The app opens on the tools grid; job name and number are optional (Quick work).
- Units and directions are switchable per job.
- Free hosting on GitHub Pages under Nick's account.
- App name is **Survey Sam** (brand lockup "SurveySam"). The storage names `surveybuddy.*`, `surveybuddy-photos`, cache names `survey-buddy-*` and the Drive folder **"Survey Buddy backup"** keep the old name on purpose so saved data and old backups still load. Do not rename them without a migration.
- Text style: tool titles and headers ALL CAPS; subtext Title Case.
- Tool card borders use the bright orange `--band-accent` (`#ff7a3d`).
- Sewer: measure down entry first; storm structure types first; system comes from structure types.
- Pipe sizes live under Reference, not Tools.
- No Feet/Bearings readout in the home band.
- Logo used exactly as supplied in `brand/`; never redrawn or recolored. Header logo heights 44 / 64 / 96 px by screen size.
- Least squares is the default traverse adjustment, with compass rule and none available.
- Level allowable uses the FGCS 1984 loop limits.
- PDFs are made in the browser with no library; field book pages are 4⅞ × 7¼ in, duplex, with a blank page-number box.

### 10.3 Dependencies between features

- Points are shared: traverse results, COGO results and imports feed Points; COGO, sewer (rim from point, run length from coordinates) and control ties read from Points.
- Level runs can come from Leica GSI import; traverses can come from Carlson RW5 import.
- Stadia feeds the level run (sight lengths, run length) and the COGO stadia tab.
- Every tool's PDF depends on `reports.js` → `sheet.js` → `pdf.js`.
- `grade.js` uses `feetInches` from `sewer.js`.
- Backup depends on `store.js` (jobs), `photos.js` (IndexedDB) and `bundle.js`; Drive backup adds `gdrive.js`, `backup-view.js` and `cloud-config.js`.
- Offline depends on `sw.js` ASSETS staying complete.
- GPS tags are used by notes, photos and control ties.

### 10.4 Before recommending changes

- Recommend changes that fit a no-build, no-dependency, vanilla JS app. Adding a framework or a server is a major decision for Nick.
- Treat math changes as high-risk: any change needs the audit rerun and, ideally, hand-worked cases.
- Small, separate PRs work best because each merge goes live and merges are done one at a time.
- Field use comes first: phone screens, gloves, sun glare and weak signal.
- Claude implements all code. ChatGPT's role is planning, design, prompts, independent checks of math and testing.
- No credentials, tokens or secrets are stored in this report or should be pasted into prompts.

---

## Changelog

| Date | Commit on `main` | Change |
|---|---|---|
| 2026-12-14 | `2235183` (PR #34) | First version of this report. |
