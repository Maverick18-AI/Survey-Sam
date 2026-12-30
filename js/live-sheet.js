// The "live sheet": a field book page beside a tool's inputs that fills in as
// you type, with blanks for what is still missing. Started on the sewer
// measure down screen; the traverse, level run, control ties, grade stakes and
// boundary notes screens use it too. The sewer, traverse and control tie sheets
// are drawn as a page in the same orange field book as the level run (sheetBook).
//
// Each value on the page carries a stable data-k key. After a redraw, flashSheet()
// highlights the values that changed since the last keystroke, so the eye
// lands on what the last entry filled in.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** A filled value, or a write-in blank when there is nothing yet. `wide` stretches the blank. */
export function sheetVal(k, v, { wide = false } = {}) {
  return v == null || v === ''
    ? `<span class="blank${wide ? ' wide' : ''}" data-k="${esc(k)}"></span>`
    : `<span class="val" data-k="${esc(k)}">${esc(v)}</span>`;
}

/** The heading block of a sheet: a bold title line and a small line under it. */
export function sheetHead(title, sub) {
  return `<div class="paper-head"><div><b>${esc(title)}</b></div>${sub ? `<div class="small">${esc(sub)}</div>` : ''}</div>`;
}

/** The panel title over a sheet, matching the sewer screen. */
export const sheetTitle = (title = 'Live sheet') => `<div class="row between"><h3>${esc(title)}</h3><span class="small muted">Fills in as you type</span></div>`;

/** "Job name (number) · date · units" for a sheet's small line. */
export function sheetJobLine(j, extra = [], date = new Date()) {
  const job = j && !j.quick ? `${j.name || ''}${j.client ? ` (${j.client})` : ''}` : '';
  return [job, ...extra, date.toLocaleDateString()].filter((x) => x != null && x !== '').join(' · ');
}

/**
 * One page of the orange field book (.fb and .fs in css/app.css), written in pencil.
 * `cols` are the widths of the printed columns, in percent; tables on the page use the same ones.
 */
export function sheetBook(title, sub, body, cols) {
  return `<div class="fs"><div class="fb" style="--cols:${cols.map((c) => `${c}%`).join(' ')}">
    <div class="fb-leaf fb-l" aria-hidden="true"></div><div class="fb-leaf fb-r" aria-hidden="true"></div>
    <div class="fb-cols" aria-hidden="true">${'<i></i>'.repeat(cols.length)}</div>
    <div class="fs-page"><div class="fs-title">${esc(title)}</div><div class="fs-sub">${esc(sub)}</div>${body}</div>
  </div></div>`;
}

/** A label and its value on one ruled line. A long value runs on to the next line. */
export const sheetLine = (label, value, cls = '') => `<div class="fs-line ${cls}"><span class="fs-k">${esc(label)}</span><span class="fs-v">${value}</span></div>`;

/** The column widths for a table on the page, to match the printed columns. */
export const sheetCols = (cols) => `<colgroup>${cols.map((c) => `<col style="width:${c}%">`).join('')}</colgroup>`;

/** Gives a pencil line in a sketch the slight waver of one drawn by hand. */
export const PENCIL = '<filter id="pencil" x="-5%" y="-5%" width="110%" height="110%" filterUnits="userSpaceOnUse"><feTurbulence type="fractalNoise" baseFrequency=".035" numOctaves="2" seed="4"/><feDisplacementMap in="SourceGraphic" scale="4"/></filter>';

const memory = new Map();
/**
 * Highlight values under `root` that changed since the last call with the same
 * key (a tool name plus the sheet's id). The first draw of a sheet flashes nothing.
 */
export function flashSheet(root, key) {
  if (!root) return;
  const nodes = [...root.querySelectorAll('[data-k]')];
  const now = new Map(nodes.map((n) => [n.dataset.k, n.textContent]));
  const prev = memory.get(key);
  if (prev) nodes.forEach((n) => { if (prev.get(n.dataset.k) !== n.textContent) n.classList.add('fresh'); });
  memory.set(key, now);
}

/** A "See live sheet" button for phones, where the sheet sits below the inputs. */
export const sheetJumpButton = (target = 'results') => `<button class="ghost phone-only" data-act="jump-sheet" data-target="${esc(target)}">See live sheet ↓</button>`;
