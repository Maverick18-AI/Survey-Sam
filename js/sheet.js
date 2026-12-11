// Page layout for printed sheets: lays out a report on Letter paper or on
// engineer's field book pages, then hands the drawing to pdf.js.
//
// A report is plain data, so the tool pages only describe what to print:
//   { title, sub, footer, blocks: [...] }
// Blocks:
//   { type: 'fields', items: [[label, value]], cols }   write-in lines, value optional
//   { type: 'kv', items: [[label, value]], cols }       summary figures
//   { type: 'heading', text }
//   { type: 'text', text, gray, size }
//   { type: 'table', cols: [{ h, align: 'r', wrap: true }], rows: [{ cells, bold } | { note }] }
//        a cell of null prints a blank line to write on
//   { type: 'plot', height, poly, segs, pts, north }    a plan sketch, north up (north: false for a profile)
//   { type: 'notes', min, fill, label }                 ruled lines for handwritten notes
//   { type: 'group', blocks }                           keep these on one page when possible
//   { type: 'book', cols: [{ h, w, align }], rows, split, spread }
//        a hand-kept field book grid: full-height column rules and ruled blank lines
//        to the foot of the page. With spread, columns before `split` go on the left
//        (back) page and the rest on the facing right (front) page, row for row.
//   { type: 'space', h }
import { buildPDF, textWidth } from './pdf.js';

const IN = 72;

/** The paper choices. All sizes in points. */
export const PAPERS = {
  letter: {
    label: 'Letter (8½ × 11 in)', page: [8.5 * IN, 11 * IN], frame: [8.5 * IN, 11 * IN],
    inner: 0.75 * IN, outer: 0.55 * IN, top: 0.5 * IN, bottom: 0.5 * IN,
    font: 9, row: 17, title: 13, box: [58, 26],
  },
  fieldbook: {
    label: 'Field book page (4⅞ × 7¼ in)', page: [4.875 * IN, 7.25 * IN], frame: [4.875 * IN, 7.25 * IN],
    inner: 0.45 * IN, outer: 0.25 * IN, top: 0.25 * IN, bottom: 0.27 * IN,
    font: 7.5, row: 13.5, title: 10, box: [44, 22],
  },
  fieldbookOnLetter: {
    label: 'Field book page on Letter, with cut marks', page: [8.5 * IN, 11 * IN], frame: [4.875 * IN, 7.25 * IN],
    inner: 0.45 * IN, outer: 0.25 * IN, top: 0.25 * IN, bottom: 0.27 * IN,
    font: 7.5, row: 13.5, title: 10, box: [44, 22], cutMarks: true,
  },
};

const MIN_FONT = 5.5;

/** Break text into lines that fit `width`. Long words are split. */
export function wrapText(text, width, size, bold = false) {
  const out = [];
  for (const para of String(text ?? '').split('\n')) {
    let line = '';
    for (let word of para.split(/\s+/).filter(Boolean)) {
      while (textWidth(word, size, bold) > width && word.length > 1) {
        // Split a word that is wider than the whole line
        let k = word.length - 1;
        while (k > 1 && textWidth(word.slice(0, k), size, bold) > width) k--;
        if (line) { out.push(line); line = ''; }
        out.push(word.slice(0, k));
        word = word.slice(k);
      }
      const next = line ? `${line} ${word}` : word;
      if (textWidth(next, size, bold) <= width) line = next;
      else { if (line) out.push(line); line = word; }
    }
    out.push(line);
  }
  return out;
}

/**
 * Column widths and font size for a table that must fit `avail` points.
 * Columns marked wrap share what is left after the others get their natural width.
 */
export function fitColumns(cols, rows, avail, base) {
  const pad = 6;
  for (let size = base; ; size = Math.max(MIN_FONT, size - 0.5)) {
    const nat = cols.map((c, i) => {
      let w = textWidth(c.h, size, true);
      for (const r of rows) if (r.cells) w = Math.max(w, r.cells[i] == null ? size * 4 : textWidth(String(r.cells[i]), size, r.bold));
      return w + pad;
    });
    const wrapIdx = cols.map((c, i) => (c.wrap ? i : -1)).filter((i) => i >= 0);
    const fixedSum = nat.reduce((s, w, i) => s + (cols[i].wrap ? 0 : w), 0);
    if (wrapIdx.length) {
      const left = avail - fixedSum;
      const want = wrapIdx.reduce((s, i) => s + nat[i], 0);
      const minWrap = wrapIdx.reduce((s, i) => s + Math.min(nat[i], Math.max(textWidth(cols[i].h, size, true) + pad, size * 9)), 0);
      if (left >= minWrap || size === MIN_FONT) {
        const widths = nat.slice();
        const share = Math.max(left, minWrap);
        wrapIdx.forEach((i) => { widths[i] = want > share ? (share * nat[i]) / want : nat[i]; });
        spread(widths, cols, avail);
        return { widths, size };
      }
    } else if (fixedSum <= avail || size === MIN_FONT) {
      const widths = nat.slice();
      spread(widths, cols, avail);
      return { widths, size };
    }
  }
}

// Hand out spare width so the table spans the line. Wrap columns take most of
// it, and the other columns get some breathing room first.
function spread(widths, cols, avail) {
  const used = widths.reduce((a, b) => a + b, 0);
  let extra = avail - used;
  if (extra <= 0) { const k = avail / used; widths.forEach((w, i) => { widths[i] = w * k; }); return; }
  const wrapIdx = cols.map((c, i) => (c.wrap ? i : -1)).filter((i) => i >= 0);
  if (wrapIdx.length) {
    const fixedIdx = widths.map((_, i) => i).filter((i) => !cols[i].wrap);
    const fixedSum = fixedIdx.reduce((s, i) => s + widths[i], 0);
    const give = Math.min(extra * 0.5, fixedSum * 0.35);
    fixedIdx.forEach((i) => { widths[i] += (give * widths[i]) / fixedSum; });
    extra -= give;
  }
  const idx = wrapIdx.length ? wrapIdx : widths.map((_, i) => i);
  const tot = idx.reduce((s, i) => s + widths[i], 0);
  idx.forEach((i) => { widths[i] += (extra * widths[i]) / tot; });
}

/** Lay out a report on the chosen paper. Returns the pages for buildPDF. */
export function layout(doc, paperKey = 'letter', { evenPages = false, date = new Date() } = {}) {
  const P = PAPERS[paperKey] || PAPERS.letter;
  const [PW, PH] = P.page;
  const [FW, FH] = P.frame;
  const fx0 = (PW - FW) / 2, fy0 = (PH - FH) / 2;
  const contentW = FW - P.inner - P.outer;
  const lineH = P.font * 1.3;
  const pages = [];
  let ops, x0, y, yMax, pageTop;

  const dateText = date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

  function newPage(label = doc.title) {
    const i = pages.length;
    const front = i % 2 === 0; // page 1 is the front of the sheet: the binding is on its left
    const left = fx0 + (front ? P.inner : P.outer);
    ops = [];
    pages.push({ width: PW, height: PH, ops });
    x0 = left;
    const top = fy0 + P.top;
    // Blank box in the outer top corner for a handwritten page number
    const [bw, bh] = P.box;
    const bx = front ? fx0 + FW - P.outer - bw : fx0 + P.outer;
    ops.push({ t: 'rect', x: bx, y: top, w: bw, h: bh, stroke: 0.35, lw: 0.75 });
    ops.push({ t: 'text', x: bx + 3, y: top + 6, s: 'PAGE', size: 4.5, bold: true, gray: 0.45 });
    // Title on the binding side of the box
    const tx = front ? left : bx + bw + 8;
    const tw = contentW - bw - 8;
    ops.push({ t: 'text', x: tx, y: top + P.title * 0.95, s: clip(label, tw, P.title, true), size: P.title, bold: true });
    if (doc.sub) ops.push({ t: 'text', x: tx, y: top + P.title + P.font * 1.25, s: clip(doc.sub, tw, P.font - 0.5), size: P.font - 0.5, gray: 0.35 });
    const ruleY = top + Math.max(bh, P.title + P.font * 1.25 + 3) + 4;
    ops.push({ t: 'line', x1: left, y1: ruleY, x2: left + contentW, y2: ruleY, w: 1.1 });
    // Footer
    const fy = fy0 + FH - P.bottom + P.font * 0.2;
    const foot = `${doc.footer || 'Survey Buddy'} · printed ${dateText}`;
    ops.push({ t: 'text', x: front ? left : left + contentW, y: fy, s: clip(foot, contentW, P.font - 1.5), size: P.font - 1.5, gray: 0.5, align: front ? 'left' : 'right' });
    y = ruleY + lineH * 0.9;
    yMax = fy0 + FH - P.bottom - P.font * 1.4;
    if (P.cutMarks) cutMarks(ops, fx0, fy0, FW, FH);
    pageTop = y;
  }

  const room = () => yMax - y;
  // Start a new page when `h` does not fit, unless this page is still empty
  const ensure = (h) => { if (h > room() && y > pageTop + 0.5) newPage(); };
  const page = () => newPage();

  // ---- blocks ----
  function measure(b) {
    switch (b.type) {
      case 'heading': return lineH * 1.7;
      case 'space': return b.h ?? lineH * 0.6;
      case 'text': { const s = b.size || P.font; return wrapText(b.text, contentW, s).length * s * 1.3 + 3; }
      case 'fields': { const cols = b.cols || 2; return Math.ceil(b.items.length / cols) * P.row * 1.25 + 2; }
      case 'kv': { const cols = kvCols(b); return Math.ceil(b.items.length / cols) * (P.font * 2.6) + 4 + P.font * 0.8; }
      case 'plot': return plotHeight(b) + 6;
      case 'notes': return (b.min ?? 3) * P.row + lineH * 1.3;
      case 'table': {
        const fit = fitColumns(b.cols, b.rows, contentW, P.font);
        return headRowH(fit) + b.rows.reduce((s, r) => s + rowHeight(b, r, fit), 0) + (b.title ? lineH * 1.7 : 0);
      }
      case 'group': return b.blocks.reduce((s, c) => s + measure(c), 0);
      case 'book': return P.row * 6;
      default: return 0;
    }
  }
  const kvCols = (b) => b.cols || (contentW > 400 ? 3 : 2);
  const plotHeight = (b) => Math.min(b.height ?? contentW * 0.6, (yMax - (fy0 + P.top)) * 0.6);
  const headRowH = (fit) => fit.size * 1.3 + 7;
  function rowHeight(b, r, fit) {
    if (r.note != null) return wrapText(r.note, contentW - 8, fit.size - 0.5).length * (fit.size * 1.25) + 4;
    let lines = 1;
    b.cols.forEach((c, i) => { if (c.wrap && r.cells[i] != null) lines = Math.max(lines, wrapText(String(r.cells[i]), fit.widths[i] - 6, fit.size, r.bold).length); });
    return Math.max(P.row, lines * fit.size * 1.25 + (P.row - fit.size * 1.25));
  }

  function draw(b) {
    switch (b.type) {
      case 'space': y += b.h ?? lineH * 0.6; break;
      case 'heading':
        ensure(lineH * 1.7 + P.row * 2);
        y += lineH * 0.55;
        ops.push({ t: 'text', x: x0, y: y + P.font, s: String(b.text).toUpperCase(), size: P.font + 0.5, bold: true });
        y += lineH * 1.15;
        break;
      case 'text': {
        const s = b.size || P.font;
        for (const ln of wrapText(b.text, contentW, s)) {
          ensure(s * 1.3);
          ops.push({ t: 'text', x: x0, y: y + s, s: ln, size: s, gray: b.gray ?? 0, bold: b.bold });
          y += s * 1.3;
        }
        y += 3;
        break;
      }
      case 'fields': {
        const cols = b.cols || 2;
        const gap = 14, cw = (contentW - gap * (cols - 1)) / cols, h = P.row * 1.25;
        for (let i = 0; i < b.items.length; i += cols) {
          ensure(h);
          b.items.slice(i, i + cols).forEach(([label, value], k) => {
            const cx = x0 + k * (cw + gap);
            const lw = textWidth(label, P.font - 0.5, true) + 5;
            ops.push({ t: 'text', x: cx, y: y + h - 4, s: label, size: P.font - 0.5, bold: true, gray: 0.3 });
            ops.push({ t: 'line', x1: cx + lw, y1: y + h - 2, x2: cx + cw, y2: y + h - 2, w: 0.5, gray: 0.55 });
            if (value != null && value !== '') ops.push({ t: 'text', x: cx + lw + 3, y: y + h - 4, s: clip(value, cw - lw - 4, P.font), size: P.font });
          });
          y += h;
        }
        y += 2;
        break;
      }
      case 'kv': {
        const cols = kvCols(b), cw = contentW / cols, h = P.font * 2.6;
        y += P.font * 0.8;
        for (let i = 0; i < b.items.length; i += cols) {
          ensure(h);
          b.items.slice(i, i + cols).forEach(([label, value], k) => {
            const cx = x0 + k * cw;
            ops.push({ t: 'text', x: cx, y: y + P.font * 0.9, s: clip(String(label).toUpperCase(), cw - 6, P.font - 2, true), size: P.font - 2, bold: true, gray: 0.4 });
            ops.push({ t: 'text', x: cx, y: y + P.font * 2.05, s: clip(value, cw - 6, P.font + 0.5, true), size: P.font + 0.5, bold: true });
          });
          y += h;
        }
        y += 4;
        break;
      }
      case 'table': drawTable(b); break;
      case 'book': drawBook(b); break;
      case 'plot': {
        const h = plotHeight(b);
        ensure(h + 6);
        drawPlot(ops, b, x0, y, contentW, h, P.font);
        y += h + 6;
        break;
      }
      case 'notes': {
        const min = b.min ?? 3;
        ensure(lineH * 1.3 + min * P.row);
        ops.push({ t: 'text', x: x0, y: y + P.font, s: (b.label || 'Notes').toUpperCase(), size: P.font - 1, bold: true, gray: 0.4 });
        y += lineH * 1.3;
        for (let n = 0; b.fill ? y + P.row <= yMax : n < min; n++) {
          if (y + P.row > yMax) page();
          y += P.row;
          ops.push({ t: 'line', x1: x0, y1: y, x2: x0 + contentW, y2: y, w: 0.4, gray: 0.7 });
        }
        break;
      }
      case 'group': {
        const h = measure(b);
        if (h <= room() || y <= pageTop + 0.5) { b.blocks.forEach(draw); break; }
        if (h <= yMax - (fy0 + P.top) - 60) page();
        b.blocks.forEach(draw);
        break;
      }
      default: break;
    }
  }

  function drawTable(b) {
    const fit = fitColumns(b.cols, b.rows, contentW, P.font);
    const { widths, size } = fit;
    const hh = headRowH(fit);
    const firstRow = b.rows.length ? rowHeight(b, b.rows[0], fit) : 0;
    if (b.title) { ensure(lineH * 1.7 + hh + firstRow); draw({ type: 'heading', text: b.title }); }
    const head = () => {
      ops.push({ t: 'rect', x: x0, y, w: contentW, h: hh, fill: 0.9 });
      let cx = x0;
      b.cols.forEach((c, i) => {
        const tx = c.align === 'r' ? cx + widths[i] - 3 : cx + 3;
        ops.push({ t: 'text', x: tx, y: y + hh - 4, s: clip(c.h, widths[i] - 4, size, true), size, bold: true, align: c.align === 'r' ? 'right' : 'left' });
        cx += widths[i];
      });
      y += hh;
    };
    ensure(hh + firstRow);
    head();
    for (const r of b.rows) {
      const h = rowHeight(b, r, fit);
      if (y + h > yMax) { page(); head(); }
      if (r.note != null) {
        wrapText(r.note, contentW - 8, size - 0.5).forEach((ln, k) => ops.push({ t: 'text', x: x0 + 8, y: y + (k + 1) * size * 1.25, s: ln, size: size - 0.5, gray: 0.35 }));
      } else if (r.cells.every((v) => v == null)) {
        // An empty row to write in: the rule under it is the writing line
      } else {
        let cx = x0;
        b.cols.forEach((c, i) => {
          const v = r.cells[i];
          const w = widths[i];
          if (v == null) {
            ops.push({ t: 'line', x1: cx + 3, y1: y + h - 3, x2: cx + w - 3, y2: y + h - 3, w: 0.5, gray: 0.45, dash: [1.5, 1.5] });
          } else if (c.wrap) {
            wrapText(String(v), w - 6, size, r.bold).forEach((ln, k) => ops.push({ t: 'text', x: cx + 3, y: y + (P.row - size * 1.25) / 2 + (k + 1) * size * 1.25 - size * 0.25, s: ln, size, bold: r.bold }));
          } else {
            const s = clip(String(v), w - 4, size, r.bold);
            ops.push({ t: 'text', x: c.align === 'r' ? cx + w - 3 : cx + 3, y: y + Math.min(h, P.row) / 2 + size * 0.36, s, size, bold: r.bold, align: c.align === 'r' ? 'right' : 'left' });
          }
          cx += w;
        });
      }
      y += h;
      ops.push({ t: 'line', x1: x0, y1: y, x2: x0 + contentW, y2: y, w: r.bold ? 0.8 : 0.35, gray: r.bold ? 0.2 : 0.72 });
    }
    y += lineH * 0.5;
  }

  // ---- field book grid ----
  function drawBook(b) {
    const rowH = P.row * 1.1, hh = P.row * 1.5;
    const spread = b.spread && b.split > 0 && b.split < b.cols.length;
    if (spread) {
      // Readings go on a left-hand page, which is the back of a sheet
      if (y > pageTop + 0.5 || (pages.length - 1) % 2 === 0) {
        if ((pages.length - 1) % 2 === 1) { newPage(); draw({ type: 'notes', label: 'Notes', fill: true, min: 1 }); }
        newPage();
      }
    } else ensure(hh + rowH * 4);
    let i = 0;
    do {
      const n = Math.max(1, Math.floor((yMax - y - hh) / rowH));
      const chunk = b.rows.slice(i, i + n);
      const top = y;
      if (spread) {
        grid(b.cols.slice(0, b.split), chunk.map((r) => ({ ...r, cells: r.cells.slice(0, b.split) })), n, -1, 0);
        newPage();
        y = top;
        grid(b.cols.slice(b.split), chunk.map((r) => ({ ...r, cells: r.cells.slice(b.split) })), n, -1, b.split);
      } else grid(b.cols, chunk, n, b.split ?? -1, 0);
      i += n;
      if (i < b.rows.length) newPage();
    } while (i < b.rows.length);

    function grid(cols, rows, n, dbl) {
      const tot = cols.reduce((s, c) => s + (c.w || 1), 0);
      const widths = cols.map((c) => (contentW * (c.w || 1)) / tot);
      const size = Math.min(P.font, P.row * 0.62);
      const bottom = y + hh + n * rowH;
      // Column heads
      let cx = x0;
      cols.forEach((c, k) => {
        ops.push({ t: 'text', x: cx + widths[k] / 2, y: y + hh / 2 + size * 0.38, s: clip(c.h, widths[k] - 4, size, true), size, bold: true, align: 'center' });
        cx += widths[k];
      });
      ops.push({ t: 'line', x1: x0, y1: y, x2: x0 + contentW, y2: y, w: 1 });
      ops.push({ t: 'line', x1: x0, y1: y + hh - 1.5, x2: x0 + contentW, y2: y + hh - 1.5, w: 0.5 });
      ops.push({ t: 'line', x1: x0, y1: y + hh, x2: x0 + contentW, y2: y + hh, w: 0.5 });
      // Ruled lines, then the readings on them
      for (let k = 1; k <= n; k++) {
        const ly = y + hh + k * rowH;
        ops.push({ t: 'line', x1: x0, y1: ly, x2: x0 + contentW, y2: ly, w: k === n ? 1 : 0.35, gray: k === n ? 0 : 0.6 });
      }
      rows.forEach((r, k) => {
        const ry = y + hh + k * rowH;
        if (r.bold) ops.push({ t: 'line', x1: x0, y1: ry + 1.5, x2: x0 + contentW, y2: ry + 1.5, w: 0.5 });
        let tx = x0;
        cols.forEach((c, ci) => {
          const v = r.cells[ci];
          if (v != null && v !== '') {
            const w = widths[ci];
            ops.push({ t: 'text', x: c.align === 'r' ? tx + w - 3 : tx + 3, y: ry + rowH - rowH * 0.28, s: clip(String(v), w - 5, size, r.bold), size, bold: r.bold, align: c.align === 'r' ? 'right' : 'left' });
          }
          tx += widths[ci];
        });
      });
      // Full-height column rules, a double rule where the right-hand page would start
      cx = x0;
      for (let k = 0; k <= cols.length; k++) {
        const heavy = k === 0 || k === cols.length;
        ops.push({ t: 'line', x1: cx, y1: y, x2: cx, y2: bottom, w: heavy ? 1 : 0.5, gray: heavy ? 0 : 0.3 });
        if (k === dbl) ops.push({ t: 'line', x1: cx - 2, y1: y, x2: cx - 2, y2: bottom, w: 0.5, gray: 0.3 });
        if (k < cols.length) cx += widths[k];
      }
      y = bottom + lineH * 0.5;
    }
  }

  page();
  for (const b of doc.blocks) draw(b);
  // Two-sided printing: give the last sheet a back with lines for notes
  if (evenPages && pages.length % 2 === 1) {
    page();
    draw({ type: 'notes', label: 'Notes', fill: true, min: 1 });
  }
  return pages;
}

/** Shorten text with an ellipsis so it fits `width`. */
function clip(text, width, size, bold = false) {
  let s = String(text ?? '');
  if (textWidth(s, size, bold) <= width) return s;
  while (s.length > 1 && textWidth(`${s}…`, size, bold) > width) s = s.slice(0, -1);
  return `${s}…`;
}

function cutMarks(ops, x, y, w, h) {
  const L = 18, g = 6;
  const m = (x1, y1, x2, y2) => ops.push({ t: 'line', x1, y1, x2, y2, w: 0.4, gray: 0 });
  for (const [cx, sx] of [[x, -1], [x + w, 1]]) {
    for (const [cy, sy] of [[y, -1], [y + h, 1]]) {
      m(cx + sx * g, cy, cx + sx * (g + L), cy);
      m(cx, cy + sy * g, cx, cy + sy * (g + L));
    }
  }
  ops.push({ t: 'text', x: x + w / 2, y: y + h + 30, s: 'Cut on the marks: 4-7/8 x 7-1/4 in. Print at actual size (100%), two-sided, flip on long edge.', size: 7, gray: 0.45, align: 'center' });
}

/** Draw a plan sketch scaled to fit the box, north up. */
function drawPlot(ops, b, x, y, w, h, font) {
  const all = [...(b.poly || []), ...(b.pts || []).map((p) => [p.x, p.y]), ...(b.segs || []).flatMap((s) => [s.a, s.b])]
    .filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
  ops.push({ t: 'rect', x, y, w, h, stroke: 0.75, lw: 0.5 });
  if (!all.length) return;
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const pad = font * 3.2;
  const s = Math.min((w - 2 * pad) / Math.max(maxX - minX, 1e-9), (h - 2 * pad) / Math.max(maxY - minY, 1e-9));
  const ox = x + (w - s * (maxX - minX)) / 2, oy = y + (h - s * (maxY - minY)) / 2;
  const X = (v) => ox + (v - minX) * s, Y = (v) => y + h - (oy - y) - (v - minY) * s;
  const poly = b.poly || [];
  for (let i = 1; i < poly.length; i++) ops.push({ t: 'line', x1: X(poly[i - 1][0]), y1: Y(poly[i - 1][1]), x2: X(poly[i][0]), y2: Y(poly[i][1]), w: 1.4 });
  for (const sg of b.segs || []) {
    const [ax, ay, bx2, by] = [X(sg.a[0]), Y(sg.a[1]), X(sg.b[0]), Y(sg.b[1])];
    ops.push({ t: 'line', x1: ax, y1: ay, x2: bx2, y2: by, w: 1, dash: sg.dash ? [3, 2] : undefined });
    if (sg.label) ops.push({ t: 'text', x: (ax + bx2) / 2, y: (ay + by) / 2 - 3, s: sg.label, size: font - 1, bold: true, align: 'center', gray: 0.2 });
  }
  const cx = x + w / 2, cy = y + h / 2;
  for (const p of b.pts || []) {
    const px = X(p.x), py = Y(p.y);
    if (p.mark === 'square') ops.push({ t: 'rect', x: px - 3, y: py - 3, w: 6, h: 6, stroke: 0, fill: 1, lw: 0.8 });
    else ops.push({ t: 'circle', x: px, y: py, r: p.mark === 'big' ? 3.5 : 2.4, fill: 0 });
    if (p.label) {
      const right = px >= cx - 2;
      ops.push({ t: 'text', x: px + (right ? 5 : -5), y: py + (py < cy ? -4 : font + 2), s: p.label, size: font - 0.5, align: right ? 'left' : 'right' });
    }
  }
  // North arrow in the top right corner (left off for profiles: north: false)
  if (b.north === false) { if (b.caption) ops.push({ t: 'text', x: x + 4, y: y + h - 4, s: b.caption, size: font - 1.5, gray: 0.45 }); return; }
  const nx = x + w - 12, ny = y + 8;
  ops.push({ t: 'line', x1: nx, y1: ny + 16, x2: nx, y2: ny, w: 1 });
  ops.push({ t: 'line', x1: nx - 3, y1: ny + 5, x2: nx, y2: ny, w: 1 });
  ops.push({ t: 'line', x1: nx + 3, y1: ny + 5, x2: nx, y2: ny, w: 1 });
  ops.push({ t: 'text', x: nx, y: ny + 16 + font, s: 'N', size: font - 0.5, bold: true, align: 'center' });
  if (b.caption) ops.push({ t: 'text', x: x + 4, y: y + h - 4, s: b.caption, size: font - 1.5, gray: 0.45 });
}

/** Lay out and write the PDF in one step. */
export function reportPDF(doc, paperKey = 'letter', opts = {}) {
  const pages = layout(doc, paperKey, opts);
  return buildPDF(pages, { title: doc.title, duplex: !!opts.evenPages, exactSize: paperKey === 'fieldbook', date: opts.date });
}
