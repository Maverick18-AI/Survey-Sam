import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPDF, winAnsi, textWidth } from '../js/pdf.js';
import { layout, fitColumns, wrapText, reportPDF, PAPERS } from '../js/sheet.js';
import { traverseReport, levelReport, sewerReport, tieReport, notesReport, pointsReport, pdfName } from '../js/reports.js';
import { exampleJob } from '../js/store.js';
import { computeTraverse } from '../js/traverse.js';
import { leastSquaresTraverse } from '../js/lsq.js';
import { computeLevel } from '../js/level.js';
import { computeStructure, pipeRuns } from '../js/sewer.js';

const date = new Date('2026-12-10T12:00:00');
const latin1 = (bytes) => Array.from(bytes, (b) => String.fromCharCode(b)).join('');

test('text maps to WinAnsi, with stand-ins for symbols it lacks', () => {
  assert.deepEqual(winAnsi('A°±'), [65, 0xB0, 0xB1]);
  assert.deepEqual(winAnsi('–'), [0x96]);
  assert.equal(String.fromCharCode(...winAnsi('−0.005 → 2')), '-0.005 -> 2');
  assert.equal(String.fromCharCode(...winAnsi('ΣBS')), 'Sum BS');
  assert.equal(textWidth('0', 10), 5.56);
  assert.ok(textWidth('W', 10, true) > textWidth('i', 10, true));
});

test('the PDF file is well formed: header, objects, xref offsets, trailer', () => {
  const bytes = buildPDF([{ width: 351, height: 522, ops: [
    { t: 'text', x: 20, y: 30, s: 'N 45°30\'15" E (test) \\ back', size: 9 },
    { t: 'line', x1: 0, y1: 0, x2: 100, y2: 100, dash: [2, 2] },
    { t: 'rect', x: 10, y: 10, w: 20, h: 20, stroke: 0, fill: 0.9 },
    { t: 'circle', x: 50, y: 50, r: 3, fill: 0 },
  ] }], { title: 'Test', duplex: true, exactSize: true, date });
  const s = latin1(bytes);
  assert.ok(s.startsWith('%PDF-1.7\n'));
  assert.ok(s.trimEnd().endsWith('%%EOF'));
  assert.match(s, /\/MediaBox \[0 0 351 522\]/);
  assert.match(s, /\/Duplex \/DuplexFlipLongEdge/);
  assert.match(s, /\/PrintScaling \/None/);
  assert.match(s, /\(N 45\\26030'15" E \\\(test\\\) \\\\ back\) Tj/); // ° as octal 260, parentheses and backslash escaped
  const xref = Number(s.match(/startxref\n(\d+)/)[1]);
  assert.ok(s.startsWith('xref', xref));
  const entries = s.slice(xref).split('\n').slice(3).filter((l) => / n $/.test(l));
  entries.forEach((l, i) => assert.ok(s.startsWith(`${i + 1} 0 obj`, Number(l.slice(0, 10))), `object ${i + 1} offset`));
  // Stream lengths match
  for (const m of s.matchAll(/<< \/Length (\d+) >>\nstream\n/g)) {
    const start = m.index + m[0].length;
    assert.equal(s.slice(start + Number(m[1]), start + Number(m[1]) + 10), '\nendstream');
  }
});

test('wrapped text fits the width and keeps every word', () => {
  const text = 'Found iron pipe at the northeast corner, bent to the south, with a plastic cap reading LS 12345';
  const lines = wrapText(text, 80, 8);
  assert.ok(lines.length > 2);
  lines.forEach((l) => assert.ok(textWidth(l, 8) <= 80, l));
  assert.equal(lines.join(' '), text);
});

test('table columns fill the line exactly and shrink type only when needed', () => {
  const cols = [{ h: 'Point' }, { h: 'Northing', align: 'r' }, { h: 'Description', wrap: true }];
  const rows = [{ cells: ['1', '5000.000', 'Iron pipe found'] }];
  const a = fitColumns(cols, rows, 300, 8);
  assert.equal(a.size, 8);
  assert.ok(Math.abs(a.widths.reduce((x, y) => x + y, 0) - 300) < 1e-6);
  const wide = Array.from({ length: 12 }, (_, i) => ({ h: `Column ${i}`, align: 'r' }));
  const b = fitColumns(wide, [{ cells: wide.map(() => '-12345.678') }], 300, 8);
  assert.ok(b.size < 8);
  assert.ok(Math.abs(b.widths.reduce((x, y) => x + y, 0) - 300) < 1e-6);
});

// Every report from the example job, on every paper
function allReports(narrow) {
  const j = exampleJob();
  const t = j.traverses[0], l = j.levels[0], s = j.sewers[0];
  const reduced = s.structures.map((st) => computeStructure(st, j.units));
  const cp = j.ties[0] || { name: 'CP-1', mark: 'Mag nail', n: '5000', e: '5000', z: '', location: 'Curb', notes: '', ties: [{ object: 'Hydrant', dist: '23.4', dir: 'NE' }] };
  return {
    traverse: traverseReport(j, { ...t, adjust: 'lsq' }, { r: computeTraverse(t), raw: computeTraverse({ ...t, adjust: 'none', balanceAngles: false }), ls: leastSquaresTraverse(t) }, { narrow, date }),
    compass: traverseReport(j, { ...t, adjust: 'compass' }, { r: computeTraverse(t), raw: computeTraverse({ ...t, adjust: 'none', balanceAngles: false }), ls: null }, { narrow, date }),
    level: levelReport(j, l, computeLevel({ ...l, units: j.units }), { narrow, date }),
    sewer: sewerReport(j, s, { reduced, runs: pipeRuns(reduced) }, { narrow, date }),
    ties: tieReport(j, cp, { narrow, date }),
    notes: notesReport(j, [{ time: '2026-12-02T13:00:00', text: 'Clear, 40F', tag: 'Weather' }], { date }),
    points: pointsReport({ ...j, points: [{ name: '1', n: 5000, e: 5000, z: '100.25', desc: 'IP FND' }] }, { date }),
  };
}

for (const paper of Object.keys(PAPERS)) {
  test(`${paper}: every report stays inside the page margins`, () => {
    const P = PAPERS[paper];
    const fx0 = (P.page[0] - P.frame[0]) / 2, fy0 = (P.page[1] - P.frame[1]) / 2;
    for (const [name, doc] of Object.entries(allReports(paper !== 'letter'))) {
      const pages = layout(doc, paper, { date });
      for (const [pi, pg] of pages.entries()) {
        assert.deepEqual([pg.width, pg.height], P.page);
        for (const op of pg.ops) {
          if (op.t !== 'text' || op.y > fy0 + P.frame[1]) continue; // cut-mark caption sits below the trimmed page
          const w = textWidth(op.s, op.size, op.bold);
          const left = op.align === 'right' ? op.x - w : op.align === 'center' ? op.x - w / 2 : op.x;
          assert.ok(left >= fx0 + Math.min(P.inner, P.outer) - 0.5 && left + w <= fx0 + P.frame[0] - Math.min(P.inner, P.outer) + 0.5,
            `${name} page ${pi + 1}: "${op.s}" runs past the margin`);
          assert.ok(op.y > fy0 && op.y < fy0 + P.frame[1], `${name} page ${pi + 1}: "${op.s}" is off the page`);
        }
      }
    }
  });
}

test('field book pages: exact size, even page count for two-sided, page number box on the outer edge', () => {
  const doc = allReports(true).traverse;
  const pages = layout(doc, 'fieldbook', { evenPages: true, date });
  assert.equal(pages.length % 2, 0);
  const box = (pg) => pg.ops.find((o) => o.t === 'rect' && o.stroke != null && o.fill == null);
  const front = box(pages[0]), back = box(pages[1]);
  assert.ok(front.x > 351 / 2, 'front page: box on the right, away from the binding');
  assert.ok(back.x < 351 / 2, 'back page: box on the left');
  assert.ok(Math.abs((front.x + front.w) - (351 - PAPERS.fieldbook.outer)) < 1e-6);
  assert.ok(Math.abs(back.x - PAPERS.fieldbook.outer) < 1e-6);
  // The box is empty: only the small PAGE label is printed in it
  const inBox = pages[0].ops.filter((o) => o.t === 'text' && o.x >= front.x && o.x <= front.x + front.w && o.y <= front.y + front.h && o.y >= front.y);
  assert.deepEqual(inBox.map((o) => o.s), ['PAGE']);
});

test('field book on Letter: page centered with cut marks, so the back lines up when duplexed', () => {
  const pages = layout(allReports(true).level, 'fieldbookOnLetter', { date });
  const P = PAPERS.fieldbookOnLetter;
  const lines = pages[0].ops.filter((o) => o.t === 'line');
  const x0 = (612 - P.frame[0]) / 2;
  assert.ok(lines.some((o) => o.x1 === x0 && o.x2 === x0 && o.y1 < (792 - P.frame[1]) / 2), 'vertical cut mark above the left trim edge');
});

test('reports print numbers with the app\'s rounding and leave blanks to fill in', () => {
  const r = allReports(false);
  const text = (doc) => layout(doc, 'letter', { date }).flatMap((p) => p.ops.filter((o) => o.t === 'text').map((o) => o.s)).join('\n');
  const tv = text(r.traverse);
  assert.match(tv, /421\.953/);
  assert.match(tv, /UNADJUSTED \(AS MEASURED\)/);
  assert.match(tv, /LEAST SQUARES ADJUSTMENT/);
  assert.match(tv, /RESIDUALS/);
  assert.match(text(r.compass), /COMPASS RULE ADJUSTMENT/);
  assert.doesNotMatch(tv + text(r.compass), /NaN|undefined/);
  assert.match(tv, /1:\d{1,3}(,\d{3})*/);
  const lv = text(r.level);
  assert.match(lv, /Arithmetic check|ARITHMETIC CHECK/i);
  assert.match(lv, /102\.450/);
  // MH-8 has no sump measure down in the example, so its invert line is blank: a write-in line, not a dash
  const sw = layout(r.sewer, 'letter', { date });
  assert.ok(sw[0].ops.some((o) => o.t === 'line' && o.dash), 'dotted write-in lines for missing values');
  assert.doesNotMatch(text(r.sewer), /NaN|undefined|—\s*$/m);
});

test('reportPDF writes a file a reader can open, and names are safe', () => {
  const bytes = reportPDF(allReports(true).sewer, 'fieldbook', { evenPages: true, date });
  const s = latin1(bytes);
  assert.equal((s.match(/\/Type \/Page /g) || []).length % 2, 0);
  assert.match(s, /\/PickTrayByPDFSize true/);
  assert.equal(pdfName('traverse', 'Boundary loop #2'), 'traverse_Boundary_loop_2.pdf');
});

test('level notes print like a hand-kept level book', () => {
  const doc = allReports(true).level;
  const book = doc.blocks.find((b) => b.type === 'book');
  // A turning point keeps its FS and BS on one line, as written in the field
  const tp1 = book.rows.find((r) => r.cells[0] === 'TP1');
  assert.equal(tp1.cells[3], '2.210');
  assert.equal(tp1.cells[1], '3.887');
  const pages = layout(doc, 'fieldbook', { evenPages: true, date });
  const texts = (p) => p.ops.filter((o) => o.t === 'text').map((o) => o.s);
  // Page 2 (a left-hand page, the back of sheet 1) has the readings; page 3 faces it with descriptions
  assert.ok(texts(pages[1]).includes('H.I.') && texts(pages[1]).includes('108.639'));
  assert.ok(!texts(pages[1]).includes('Description'));
  assert.ok(texts(pages[2]).includes('Description') && texts(pages[2]).includes('Sanitary MH rim'));
  // Same reading on the same ruled line on both pages
  const yOf = (p, s) => p.ops.find((o) => o.t === 'text' && o.s === s).y;
  assert.equal(yOf(pages[1], '106.689'), yOf(pages[2], '106.691'));
  // Ruled blank lines run to the foot of the page
  const rules = pages[1].ops.filter((o) => o.t === 'line' && o.y1 === o.y2);
  assert.ok(rules.length > 25);
  assert.equal(pages.length % 2, 0);
});
