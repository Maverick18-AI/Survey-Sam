// A small PDF writer with no dependencies.
//
// It uses the standard Helvetica fonts that every PDF reader has built in, so
// nothing is embedded and the files stay small (a few KB a page). Text is
// written in WinAnsi encoding, which covers the symbols survey sheets use
// (° ' " ± · – —). Anything outside it is swapped for a close ASCII spelling.
//
// Coordinates passed in are in points (1/72 in) measured from the TOP-LEFT of
// the page, like the screen. They are flipped to PDF's bottom-left origin here.

// Advance widths (per 1000 units of font size) for characters 32..126.
const HELV = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const HELV_B = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
  975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
  333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611,
  611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];
// Widths of the WinAnsi characters above 126 that the app uses.
const HIGH = { 0xB0: 400, 0xB1: 584, 0x96: 556, 0x97: 1000, 0xB7: 278, 0xB2: 333, 0xB3: 333, 0xD7: 584, 0xBD: 834, 0xBC: 834, 0xBE: 834, 0x95: 350, 0x92: 222, 0x93: 333, 0x94: 333 };

// Unicode characters that WinAnsi puts in the 0x80..0x9F block.
const CP1252 = { 0x2013: 0x96, 0x2014: 0x97, 0x2022: 0x95, 0x2018: 0x91, 0x2019: 0x92, 0x201C: 0x93, 0x201D: 0x94, 0x2026: 0x85, 0x20AC: 0x80 };
// Characters with no WinAnsi code, and what to print instead.
const SWAP = { '−': '-', '→': '->', '←': '<-', 'Σ': 'Sum ', '√': 'sqrt ', '′': "'", '″': '"', '≈': '~', '≤': '<=', '≥': '>=', ' ': ' ', ' ': ' ', ' ': ' ', '✓': 'OK', '✕': 'x', '↔': '<->' };

/** Turn text into WinAnsi byte values (numbers 0..255). */
export function winAnsi(text) {
  const out = [];
  for (const ch of String(text ?? '')) {
    if (SWAP[ch] != null) { for (const c of SWAP[ch]) out.push(c.charCodeAt(0)); continue; }
    const cp = ch.codePointAt(0);
    if (cp === 9) { out.push(32); continue; }
    if (cp < 32) continue;
    if (cp < 127) out.push(cp);
    else if (CP1252[cp]) out.push(CP1252[cp]);
    else if (cp >= 0xA0 && cp <= 0xFF) out.push(cp);
    else out.push(63); // '?'
  }
  return out;
}

/** Width of text in points, set in Helvetica (bold when `bold`). */
export function textWidth(text, size, bold = false) {
  const table = bold ? HELV_B : HELV;
  let w = 0;
  for (const c of winAnsi(text)) w += c >= 32 && c <= 126 ? table[c - 32] : HIGH[c] ?? 556;
  return (w * size) / 1000;
}

const num = (v) => {
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? '0' : String(r);
};
const gray = (g, stroke) => `${num(g)} ${stroke ? 'G' : 'g'}`;

function pdfString(text) {
  let s = '';
  for (const c of winAnsi(text)) {
    if (c === 40 || c === 41 || c === 92) s += '\\' + String.fromCharCode(c);
    else if (c < 32 || c > 126) s += '\\' + c.toString(8).padStart(3, '0');
    else s += String.fromCharCode(c);
  }
  return `(${s})`;
}

/**
 * Write a PDF.
 * pages: [{ width, height, ops: [...] }] with ops of these shapes (top-left coordinates, points):
 *   { t: 'text', x, y, s, size, bold, gray, align: 'left'|'right'|'center' }  (y is the baseline)
 *   { t: 'line', x1, y1, x2, y2, w, gray, dash: [on, off] }
 *   { t: 'rect', x, y, w, h, stroke, fill, lw }   (stroke/fill are gray levels 0..1, or null)
 *   { t: 'circle', x, y, r, stroke, fill, lw }
 * opts: { title, duplex: true|false, exactSize: true|false }
 * Returns a Uint8Array.
 */
export function buildPDF(pages, opts = {}) {
  const objs = []; // object bodies, index + 1 = object number
  const add = (body) => { objs.push(body); return objs.length; };
  const catalog = add(null);
  const pagesObj = add(null);
  const fR = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const fB = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const kids = [];
  for (const pg of pages) {
    const H = pg.height;
    const c = [];
    for (const op of pg.ops) {
      if (op.t === 'text') {
        const size = op.size || 9;
        const w = textWidth(op.s, size, op.bold);
        const x = op.align === 'right' ? op.x - w : op.align === 'center' ? op.x - w / 2 : op.x;
        c.push(`${gray(op.gray ?? 0)} BT /${op.bold ? 'F2' : 'F1'} ${num(size)} Tf ${num(x)} ${num(H - op.y)} Td ${pdfString(op.s)} Tj ET`);
      } else if (op.t === 'line') {
        c.push(`${gray(op.gray ?? 0, true)} ${num(op.w ?? 0.5)} w [${(op.dash || []).map(num).join(' ')}] 0 d ${num(op.x1)} ${num(H - op.y1)} m ${num(op.x2)} ${num(H - op.y2)} l S [] 0 d`);
      } else if (op.t === 'rect' || op.t === 'circle') {
        let path;
        if (op.t === 'rect') path = `${num(op.x)} ${num(H - op.y - op.h)} ${num(op.w)} ${num(op.h)} re`;
        else {
          const k = 0.5523 * op.r, cx = op.x, cy = H - op.y, r = op.r;
          path = `${num(cx + r)} ${num(cy)} m ${num(cx + r)} ${num(cy + k)} ${num(cx + k)} ${num(cy + r)} ${num(cx)} ${num(cy + r)} c `
            + `${num(cx - k)} ${num(cy + r)} ${num(cx - r)} ${num(cy + k)} ${num(cx - r)} ${num(cy)} c `
            + `${num(cx - r)} ${num(cy - k)} ${num(cx - k)} ${num(cy - r)} ${num(cx)} ${num(cy - r)} c `
            + `${num(cx + k)} ${num(cy - r)} ${num(cx + r)} ${num(cy - k)} ${num(cx + r)} ${num(cy)} c h`;
        }
        const f = op.fill != null, s = op.stroke != null;
        if (!f && !s) continue;
        c.push(`${f ? gray(op.fill) : ''} ${s ? `${gray(op.stroke, true)} ${num(op.lw ?? 0.5)} w` : ''} ${path} ${f && s ? 'B' : f ? 'f' : 'S'}`.trim());
      }
    }
    const stream = c.join('\n');
    const content = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${num(pg.width)} ${num(pg.height)}] /Resources << /Font << /F1 ${fR} 0 R /F2 ${fB} 0 R >> >> /Contents ${content} 0 R >>`));
  }
  objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  // Ask the print dialog for actual size and, when wanted, two-sided printing.
  const prefs = [`/PrintScaling /None`];
  if (opts.duplex) prefs.push('/Duplex /DuplexFlipLongEdge');
  if (opts.exactSize) prefs.push('/PickTrayByPDFSize true');
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R /ViewerPreferences << ${prefs.join(' ')} >> >>`;
  const info = add(`<< /Title ${pdfString(opts.title || 'Survey Buddy')} /Producer (Survey Buddy) /CreationDate (D:${pdfDate(opts.date || new Date())}) >>`);

  let out = '%PDF-1.7\n%\xE2\xE3\xCF\xD3\n';
  const offsets = [];
  objs.forEach((body, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${body}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  // Every character in `out` is a single byte (0..255), so the string length is the byte offset.
  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xFF;
  return bytes;
}

function pdfDate(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
}
