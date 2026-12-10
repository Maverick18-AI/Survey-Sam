// Pipe sizes and types: reference data for what a crew sees in manholes, inlets and cleanouts.
//
// All sizes are in inches. `id` is the inside diameter, `od` the outside diameter, `wall`
// the barrel wall. A value is null where the standard leaves it to the maker.
//
// Sources (checked December 2026):
//  - PVC gravity sewer: ASTM D3034 (4-15 in) and ASTM F679 (18-36 in), as tabulated by
//    Westlake Pipe & Fittings product sheets for D3034 and F679 gravity sewer pipe.
//  - PVC Schedule 40: ASTM D1785 (outside diameter, minimum wall).
//  - PVC pressure: AWWA C900. Outside diameters are cast-iron OD (the same as ductile iron),
//    and DR is OD / minimum wall, so the wall here is OD / DR.
//  - Ductile iron: AWWA C151/A21.51 outside diameters; Pressure Class 350 walls and unlined
//    IDs from the McWane Ductile inside diameter submittal.
//  - Reinforced concrete: ASTM C76 Wall A / B / C thickness (inside diameter is the size);
//    elliptical ASTM C507 and arch ASTM C506 sizes. Tables as reprinted in NJIT CIM 305
//    notes, chapter 5, and checked against Iowa DOT design manual 1B-5 (Wall B).
//  - Vitrified clay: ASTM C700 sizes and strengths. ASTM leaves barrel OD to the maker,
//    so OD and wall here are Gladding, McBean bell-and-spigot averages.
//  - Corrugated HDPE: AASHTO M294 / ASTM F2306 set the inside diameter. OD is the ADS N-12
//    spec sheet value (12-60 in are +/- 1 in) and varies by maker.
//  - Corrugated metal: AASHTO M36. Sizes and pipe-arch span x rise from the Contech CMP
//    design guide.
//  - Locate colours: APWA Uniform Color Code.

/** Each material: what it is, how to spot it, and one or more size tables. */
export const MATERIALS = [
  {
    key: 'pvc', abbr: 'PVC', name: 'PVC gravity sewer', color: '#3f8f4a',
    standard: 'ASTM D3034 (4–15") · ASTM F679 (18–36")',
    use: 'Sanitary sewer mains and laterals; also storm.',
    look: 'Green (sometimes white or tan) smooth plastic with bell-and-gasket joints. "SDR 35" or "PS 46" printed along the barrel.',
    sizedBy: 'od',
    variants: [
      { label: 'SDR 35 / PS 46', rows: [
        [4, 4.215, 0.120, 3.975], [6, 6.275, 0.180, 5.915], [8, 8.400, 0.240, 7.920], [10, 10.500, 0.300, 9.900],
        [12, 12.500, 0.360, 11.780], [15, 15.300, 0.437, 14.426], [18, 18.701, 0.499, 17.703], [21, 22.047, 0.588, 20.871],
        [24, 24.803, 0.661, 23.481], [27, 27.953, 0.745, 26.463], [30, 32.000, 0.915, 30.173], [36, 38.300, 1.095, 36.110],
      ] },
      { label: 'SDR 26 / PS 115', rows: [
        [4, 4.215, 0.162, 3.891], [6, 6.275, 0.241, 5.793], [8, 8.400, 0.323, 7.754], [10, 10.500, 0.404, 9.692],
        [12, 12.500, 0.481, 11.538], [15, 15.300, 0.588, 14.125], [18, 18.701, 0.671, 17.359], [21, 22.047, 0.791, 20.465],
        [24, 24.803, 0.889, 23.025], [27, 27.953, 1.002, 25.949], [30, 32.000, 1.231, 29.535], [36, 38.300, 1.474, 35.354],
      ] },
    ],
    note: 'Nominal size is close to the inside diameter. IDs use the minimum wall, so a real pipe can be a little smaller inside.',
  },
  {
    key: 'sch40', abbr: 'PVC Sch 40', name: 'PVC Schedule 40', color: '#e7e9ea',
    standard: 'ASTM D1785',
    use: 'Building sewers, service laterals and cleanouts; drain lines.',
    look: 'White solid-wall plastic with glued (solvent weld) joints and printed "SCH 40". Thicker and a bit bigger outside than sewer PVC of the same size.',
    sizedBy: 'od',
    variants: [
      { label: 'Schedule 40', rows: [
        [2, 2.375, 0.154], [3, 3.500, 0.216], [4, 4.500, 0.237], [6, 6.625, 0.280], [8, 8.625, 0.322],
      ] },
    ],
    note: 'Iron pipe size (IPS) outside diameters, so a 4" Sch 40 is 4.500" outside, not 4.215" like SDR 35.',
  },
  {
    key: 'c900', abbr: 'C900', name: 'PVC pressure (C900)', color: '#2f6db5',
    standard: 'AWWA C900',
    use: 'Water mains and sewer force mains.',
    look: 'Blue or white for water, green for force mains, purple for reclaimed. Ductile-iron-size outside, so it fits DI fittings. "DR 18" printed on the barrel.',
    sizedBy: 'od',
    variants: [
      { label: 'DR 18', dr: 18, rows: [[4, 4.80], [6, 6.90], [8, 9.05], [10, 11.10], [12, 13.20], [14, 15.30], [16, 17.40], [18, 19.50], [20, 21.60], [24, 25.80]] },
      { label: 'DR 14', dr: 14, rows: [[4, 4.80], [6, 6.90], [8, 9.05], [10, 11.10], [12, 13.20], [14, 15.30], [16, 17.40], [18, 19.50], [20, 21.60], [24, 25.80]] },
    ],
    note: 'Wall is the minimum (OD ÷ DR).',
  },
  {
    key: 'dip', abbr: 'DIP', name: 'Ductile iron', color: '#33373a',
    standard: 'AWWA C151 / ANSI A21.51',
    use: 'Water mains, force mains, and sewer under roads or shallow cover.',
    look: 'Black, asphalt-coated iron with push-on bells. Often wrapped in loose polyethylene sleeve. Cement-lined inside.',
    sizedBy: 'od',
    variants: [
      { label: 'Pressure Class 350', rows: [
        [3, 3.96, 0.25, 3.46], [4, 4.80, 0.25, 4.30], [6, 6.90, 0.25, 6.40], [8, 9.05, 0.25, 8.55], [10, 11.10, 0.26, 10.58],
        [12, 13.20, 0.28, 12.64], [14, 15.30, 0.31, 14.68], [16, 17.40, 0.34, 16.72], [18, 19.50, 0.36, 18.78],
        [20, 21.60, 0.38, 20.84], [24, 25.80, 0.43, 24.94], [30, 32.00, 0.49, 31.02], [36, 38.30, 0.56, 37.18],
      ] },
    ],
    note: 'IDs are unlined. Cement lining takes about 1/8" to 1/4" off the inside diameter. Older cast iron (CIP) has the same outside diameters.',
  },
  {
    key: 'rcp', abbr: 'RCP', name: 'Reinforced concrete', color: '#9a9d9f',
    standard: 'ASTM C76 / AASHTO M170',
    use: 'Storm sewers, culverts, and large sanitary trunks.',
    look: 'Gray concrete with thick walls and tongue-and-groove or bell joints. Class (II–V) is stamped or painted inside near the end.',
    sizedBy: 'id',
    variants: [
      { label: 'Wall A', walls: { 12: 1.75, 15: 1.875, 18: 2, 21: 2.25, 24: 2.5, 27: 2.625, 30: 2.75, 33: 2.875, 36: 3, 42: 3.5, 48: 4, 54: 4.5, 60: 5, 66: 5.5, 72: 6, 78: 6.5, 84: 7, 90: 7.5, 96: 8, 102: 8.5, 108: 9 } },
      { label: 'Wall B', walls: { 12: 2, 15: 2.25, 18: 2.5, 21: 2.75, 24: 3, 27: 3.25, 30: 3.5, 33: 3.75, 36: 4, 42: 4.5, 48: 5, 54: 5.5, 60: 6, 66: 6.5, 72: 7, 78: 7.5, 84: 8, 90: 8.5, 96: 9, 102: 9.5, 108: 10 } },
      { label: 'Wall C', walls: { 24: 3.75, 27: 4, 30: 4.25, 33: 4.5, 36: 4.75, 42: 5.25, 48: 5.75, 54: 6.25, 60: 6.75, 66: 7.25, 72: 7.75, 78: 8.25, 84: 8.75, 90: 9.25, 96: 9.75, 102: 10.25, 108: 10.75 } },
    ],
    note: 'Size is the inside diameter. Wall B (ID ÷ 12 + 1") is the most common. Check the wall at the joint if the outside matters.',
  },
  {
    key: 'vcp', abbr: 'VCP', name: 'Vitrified clay', color: '#b4583a',
    standard: 'ASTM C700',
    use: 'Older sanitary sewers and laterals; still used for new sewers in some cities.',
    look: 'Red-brown glazed clay, short lengths (3–8 ft), bell-and-spigot joints. Brittle; often cracked at the bells.',
    sizedBy: 'id',
    variants: [
      { label: 'Extra strength', rows: [
        [4, 5.31, 0.69], [6, 7.87, null], [8, 10.02, 0.98], [10, 12.47, 1.10], [12, 14.52, 1.26], [15, 18.30, 1.71],
        [18, 21.87, 2.03], [21, 25.78, 2.36], [24, 28.85, 2.47], [27, 32.77, 2.99], [30, 36.06, 3.13], [33, 39.52, 3.23],
      ] },
    ],
    note: 'ASTM sets the inside size and strength but not the outside. OD and wall are one maker’s averages (Gladding, McBean) and vary by plant and era.',
  },
  {
    key: 'hdpe', abbr: 'HDPE', name: 'Corrugated HDPE (dual wall)', color: '#1d1f20',
    standard: 'AASHTO M294 / ASTM F2306',
    use: 'Storm sewers, culverts and underdrains.',
    look: 'Black plastic, ribbed outside and smooth inside. Big bells. Polypropylene (PP) dual wall looks the same but is often gray, green or white with a blue stripe.',
    sizedBy: 'id',
    variants: [
      { label: 'Dual wall', rows: [
        [4, 4.8], [6, 6.9], [8, 9.1], [10, 11.4], [12, 14.5], [15, 18], [18, 22], [24, 28], [30, 36], [36, 42], [42, 48], [48, 54], [60, 67],
      ] },
    ],
    note: 'Size is the inside diameter. Outside diameters are from one maker (ADS N-12) and run about ±1" on 12" and up, so other brands differ.',
  },
  {
    key: 'cmp', abbr: 'CMP', name: 'Corrugated metal', color: '#b5bcc2',
    standard: 'AASHTO M36 / ASTM A760',
    use: 'Culverts and older storm sewers.',
    look: 'Galvanized or aluminized steel (or aluminum) with ridged walls; rusts out along the invert first.',
    sizedBy: 'id',
    variants: [
      { label: '2-2/3" × 1/2" corr.', rows: [12, 15, 18, 21, 24, 30, 36, 42, 48, 54, 60, 66, 72, 78, 84].map((n) => [n]) },
      { label: '3" × 1" or 5" × 1"', rows: [54, 60, 66, 72, 78, 84, 90, 96, 102, 108, 114, 120, 126, 132, 138, 144].map((n) => [n]) },
    ],
    note: 'Size is the inside diameter (to the inside crests). Outside depends on corrugation depth and gauge.',
  },
];

/** Pipes you still find in old systems, with no size table. */
export const LEGACY = [
  { abbr: 'CIP', name: 'Cast iron', text: 'Pre-1970s water and some sewer. Same outside diameters as ductile iron; looks the same, with heavier bells.' },
  { abbr: 'ACP', name: 'Asbestos cement ("transite")', text: 'Gray-white, smooth, with sleeve couplings. 1940s–80s water and sewer. Do not cut or break it.' },
  { abbr: 'Truss', name: 'Truss pipe (ASTM D2680)', text: 'ABS or PVC double wall with a filled core, 8–15". Common 1970s–90s sanitary in some regions.' },
  { abbr: 'Brick', name: 'Brick sewer', text: 'Old city trunks, often egg-shaped or arched. Measure rise and span.' },
  { abbr: 'Orangeburg', name: 'Bituminous fiber', text: 'Black tar-paper pipe used for laterals until the 1970s. Often deformed or collapsed.' },
];

/** Shapes other than round. Sizes in inches [equivalent round, rise, span]. */
export const SHAPES = [
  {
    key: 'he', name: 'Horizontal elliptical RCP', standard: 'ASTM C507', kind: 'ellipse',
    text: 'Wider than tall. Used where cover is shallow. Called "HE" on plans, sized rise × span.',
    rows: [[18, 14, 23], [24, 19, 30], [27, 22, 34], [30, 24, 38], [33, 27, 42], [36, 29, 45], [39, 32, 49], [42, 34, 53],
      [48, 38, 60], [54, 43, 68], [60, 48, 76], [66, 53, 83], [72, 58, 91], [78, 63, 98], [84, 68, 106], [90, 72, 113],
      [96, 77, 121], [102, 82, 128], [108, 87, 136], [114, 92, 143], [120, 97, 151], [132, 106, 166], [144, 116, 180]],
  },
  {
    key: 've', name: 'Vertical elliptical RCP', standard: 'ASTM C507', kind: 'vellipse',
    text: 'Same sizes as horizontal elliptical, turned on end (rise and span swap). Used where width is tight. Called "VE".',
    rows: null,
  },
  {
    key: 'arch', name: 'Arch RCP', standard: 'ASTM C506', kind: 'arch',
    text: 'Flat-ish bottom with an arched top. Low head room under roads.',
    rows: [[15, 11, 18], [18, 13.5, 22], [21, 15.5, 26], [24, 18, 28.5], [30, 22.5, 36.25], [36, 26.625, 43.75], [42, 31.3125, 51.125],
      [48, 36, 58.5], [54, 40, 65], [60, 45, 73], [72, 54, 88], [84, 62, 102], [90, 72, 115], [96, 77.25, 122], [108, 87.125, 138],
      [120, 96.875, 154], [132, 106.5, 168.75]],
  },
  {
    key: 'parch', name: 'CMP pipe-arch', standard: 'AASHTO M36', kind: 'parch',
    text: 'Corrugated metal squashed to a wide, low shape. 2-2/3" × 1/2" corrugation sizes shown.',
    rows: [[15, 13, 17], [18, 15, 21], [21, 18, 24], [24, 20, 28], [30, 24, 35], [36, 29, 42], [42, 33, 49], [48, 38, 57],
      [54, 43, 64], [60, 47, 71], [66, 52, 77], [72, 57, 83]],
  },
  {
    key: 'box', name: 'Box culvert', standard: 'ASTM C1577', kind: 'box',
    text: 'Precast concrete box, sized span × rise in feet (e.g. 6 × 4). Invert is the inside floor.',
    rows: null,
  },
];

/** APWA Uniform Color Code for locate marks. */
export const LOCATE_COLORS = [
  ['#d7261e', 'Red', 'Electric power lines, cables, conduit and lighting cables'],
  ['#f2c500', 'Yellow', 'Gas, oil, steam, petroleum or gaseous materials'],
  ['#f07a12', 'Orange', 'Communication, alarm or signal lines, cables or conduit'],
  ['#1f6fd1', 'Blue', 'Potable water'],
  ['#2e9a45', 'Green', 'Sewers and drain lines'],
  ['#7a3db8', 'Purple', 'Reclaimed water, irrigation and slurry lines'],
  ['#ffffff', 'White', 'Proposed excavation'],
  ['#f39ac0', 'Pink', 'Temporary survey markings'],
];

export const ABBREVIATIONS = [
  ['INV', 'Invert: inside bottom of the pipe'], ['CR', 'Crown: inside top of the pipe'], ['TOP', 'Top of pipe (outside)'],
  ['RCP', 'Reinforced concrete pipe'], ['HERCP', 'Horizontal elliptical RCP'], ['RCAP', 'Reinforced concrete arch pipe'],
  ['RCBC', 'Reinforced concrete box culvert'], ['PVC', 'Polyvinyl chloride'], ['DIP', 'Ductile iron pipe'], ['CIP', 'Cast iron pipe'],
  ['VCP', 'Vitrified clay pipe'], ['ACP', 'Asbestos cement pipe'], ['HDPE', 'High density polyethylene'],
  ['CPP', 'Corrugated plastic pipe'], ['PP', 'Polypropylene'], ['CMP', 'Corrugated metal pipe'], ['CMPA', 'CMP arch'],
  ['SDR / DR', 'OD ÷ wall; higher means a thinner wall'], ['PS', 'Pipe stiffness, psi'], ['FM', 'Force main'],
  ['SAN', 'Sanitary sewer'], ['STM', 'Storm sewer'], ['MH', 'Manhole'], ['CB', 'Catch basin'], ['CO', 'Cleanout'],
];

export function material(key) {
  return MATERIALS.find((m) => m.key === key) || MATERIALS[0];
}

/** Rows for a material variant as { nominal, od, wall, id } with nulls where unknown. */
export function sizeRows(mat, variantIndex = 0) {
  const v = mat.variants[variantIndex] || mat.variants[0];
  if (v.walls) {
    return Object.entries(v.walls).map(([n, w]) => ({ nominal: +n, id: +n, wall: w, od: +n + 2 * w }));
  }
  return v.rows.map(([nominal, od = null, wall = null, id = null]) => {
    if (v.dr && od != null && wall == null) wall = od / v.dr;
    if (id == null && od != null && wall != null) id = od - 2 * wall;
    if (id == null && mat.sizedBy === 'id') id = nominal;
    return { nominal, od, wall, id };
  });
}

/**
 * Distances, in feet or metres, between the points a crew might tape to and the invert.
 * Invert is the inside bottom. Measuring to the outside top of a pipe in a manhole is common
 * when the invert is under water or debris.
 */
export function invertOffsets(d, units = 'ft') {
  const k = units === 'm' ? 0.0254 : 1 / 12;
  const has = (v) => Number.isFinite(v);
  return {
    crownToInvert: has(d.id) ? d.id * k : NaN,
    topToInvert: has(d.id) && has(d.od) ? ((d.od + d.id) / 2) * k : NaN,
    invertToBottom: has(d.id) && has(d.od) ? ((d.od - d.id) / 2) * k : NaN,
  };
}

/** Inches as a fraction to the nearest 1/16: 2.25 -> 2-1/4", 0.5 -> 1/2". */
export function inchFrac(x) {
  if (!Number.isFinite(x)) return '—';
  const s = Math.round(x * 16);
  const whole = Math.floor(s / 16);
  let num = s % 16, den = 16;
  while (num && num % 2 === 0) { num /= 2; den /= 2; }
  if (!num) return `${whole}"`;
  return whole ? `${whole}-${num}/${den}"` : `${num}/${den}"`;
}
