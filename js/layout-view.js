// Daily layout notes screen: one page of the field book per day, typed straight on
// the page like the level run. Totals and hours fill in, and a new line appears as
// each one is used. Pages live on the job as job.layouts, so they go in the job backup.
import {
  LAYOUT_CHIPS, LAYOUT_HEAD, dayKey, clock, newLayoutPage, previousPage, growRows, rowUsed,
  layoutTotals, hoursText, photosOn, longDay, shortDay, layoutText,
} from './layout.js';
import { layoutReport, pdfName } from './reports.js';
import * as live from './live-sheet.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const has = (v) => v != null && String(v).trim() !== '';

export const layoutIcon = '<svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><path d="M5 23V9.5L14 4l9 5.5V23" fill="none" stroke="currentColor" stroke-width="1.8" stroke-dasharray="3 2.4" stroke-linejoin="round"/><path d="M3 23h22" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M14 25V11" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><path d="M14 11h7l-2 2.5 2 2.5h-7z" fill="currentColor"/></svg>';

let day = '';     // the day on the screen; the tile always opens today
let draft = null; // a page nothing has been written on yet, so just looking never saves one
let current = null; // { job, page } on the screen, for the PDF

function pageFor(job, date) {
  const saved = job.layouts.find((p) => p.date === date);
  if (saved) return saved;
  if (draft?.job !== job || draft.page.date !== date) draft = { job, page: newLayoutPage(date, job.layouts) };
  return draft.page;
}

export function layoutPdf(job, o) {
  if (current?.job !== job) return null;
  return [layoutReport(job, current.page, o), pdfName('layout', current.page.date)];
}

/** One line of work: time, what, how many, and where and how it was marked. */
function rowHTML(r, i) {
  const box = (f, cls, label, ph) => `<textarea rows="1" id="dl${i}-${f}" class="${cls}" data-dlr="${i}" data-f="${f}" placeholder="${ph}" aria-label="${label}, line ${i + 1}" autocomplete="off" enterkeyhint="next">${esc(r[f])}</textarea>`;
  return `<div class="dl-row">
    ${box('time', 'd-time', 'Time', '')}${box('what', 'd-what', 'Laid out', 'Laid out')}${box('qty', 'd-qty', 'Quantity', 'Qty')}
    ${box('where', 'd-where', 'Where, offset and marks', 'Where, offset, marks')}
    ${rowUsed(r) ? `<button class="lv-x no-print" data-dl="del-row" data-i="${i}" aria-label="Remove line ${i + 1}">✕</button>` : ''}
  </div>`;
}

export function renderLayout($main, ctx) {
  const { job, save, toast, copy } = ctx;
  if (!Array.isArray(job.layouts)) job.layouts = [];
  if (!document.getElementById('layout-view') || !day) day = dayKey();
  const page = pageFor(job, day);
  growRows(page);
  current = { job, page };
  const before = previousPage(job.layouts, page.date);
  const field = (k, label, ph = '') => `<label class="dl-line"><span>${label}</span><textarea rows="1" data-dlk="${k}" placeholder="${ph}" autocomplete="off">${esc(page[k])}</textarea></label>`;
  const days = job.layouts.map((p) => p.date).filter((d) => d !== dayKey()).sort().reverse().slice(0, 7);

  $main.innerHTML = `<div class="stack lv dl" id="layout-view">
    <div id="dl-old"></div>
    <div class="fb">
      <div class="fb-leaf fb-l" aria-hidden="true"></div><div class="fb-leaf fb-r" aria-hidden="true"></div>
      <div class="lv-page">
        <div class="dl-two">
          <h1 class="dl-title">Daily field notes (construction layout)</h1>
          <div class="dl-sub">${esc([job.quick ? '' : job.name, longDay(page.date)].filter(Boolean).join(', '))}</div>
        </div>
        <div class="dl-two">
          <div>${LAYOUT_HEAD.slice(0, 3).map(([k, l]) => field(k, l)).join('')}</div>
          <div>${LAYOUT_HEAD.slice(3).map(([k, l]) => field(k, l, k === 'control' ? 'Points used, check' : 'Sheet, revision')).join('')}
            <div class="dl-line dl-site"><span>On site</span><div><input data-dlk="start" value="${esc(page.start)}" placeholder="Start" aria-label="Start time" autocomplete="off"><i>to</i><input data-dlk="finish" value="${esc(page.finish)}" placeholder="Finish" aria-label="Finish time" autocomplete="off"><b id="dl-hr"></b></div></div>
          </div>
        </div>
        ${before && has(before.left) ? `<div class="dl-from">Left from ${esc(shortDay(before.date))}: ${esc(before.left)}</div>` : ''}
        <div class="dl-table">
          <div class="dl-rules" aria-hidden="true"><i></i><i></i></div>
          <div class="dl-row dl-cols"><span class="d-time">Time</span><span class="d-what">Laid out</span><span class="d-qty">Qty</span><span class="d-where">Where, offset, marks</span></div>
          <div id="dl-rows">${page.rows.map(rowHTML).join('')}</div>
        </div>
        <div class="dl-two dl-foot">
          <div><div class="dl-line"><span>Total</span><div id="dl-total"></div></div>
            <div class="dl-line" id="dl-ph"></div></div>
          <div>${field('problems', 'Problems')}${field('left', 'Left to do')}</div>
        </div>
      </div>
    </div>
    <div class="lv-bar stuck no-print">
      <div class="dl-chips" role="group" aria-label="Add a line of work">${LAYOUT_CHIPS.map((c) => `<button class="chip" data-dl="chip" data-what="${esc(c)}">+ ${esc(c)}</button>`).join('')}</div>
    </div>
    <div class="row no-print">
      <button class="primary" data-act="pdf" data-kind="layout">Save PDF</button>
      <button data-dl="copy">Copy report</button>
    </div>
    <div class="panel stack no-print" style="gap:10px"><h3 style="margin:0">Other days</h3>
      <div class="row" style="gap:6px">${[dayKey(), ...days].map((d) => `<button class="chip" data-dl="day" data-day="${esc(d)}" aria-pressed="${d === page.date}">${d === dayKey() ? 'Today' : esc(shortDay(d))}</button>`).join('')}</div>
      <div class="row between"><label style="width:180px">Pick a date<input type="date" id="dl-pick" value="${esc(page.date)}"></label>
        ${job.layouts.includes(page) ? '<button class="danger ghost" data-dl="ask-del">Delete this page</button>' : ''}</div>
    </div>
  </div>`;

  const root = $main.querySelector('#layout-view'), book = root.querySelector('.lv-page');
  const again = () => renderLayout($main, ctx);
  const keep = () => { if (!job.layouts.includes(page)) { job.layouts.push(page); draft = null; } save(); };
  const row = (i, f) => root.querySelector(`#dl${i}-${f}`);

  // A box grows by whole ruled lines, so the writing stays on them
  const fit = (el) => {
    const rule = parseFloat(getComputedStyle(el).lineHeight);
    el.style.height = `${rule}px`;
    el.style.height = `${Math.max(1, Math.round(el.scrollHeight / rule)) * rule}px`;
  };
  const fitAll = () => root.querySelectorAll('textarea').forEach(fit);

  function results() {
    const put = (sel, k, v) => { root.querySelector(sel).innerHTML = live.sheetVal(k, v); };
    put('#dl-total', 'total', layoutTotals(page));
    put('#dl-hr', 'hr', hoursText(page));
    const n = photosOn(job, page.date);
    root.querySelector('#dl-ph').innerHTML = n ? `<span>Photos</span><div>${n} in Site photos</div>` : '';
    live.flashSheet(book, `layout:${page.id}`);
  }
  // Left open overnight, or looking back: say so, so today's work isn't written on another day's page
  function dated() {
    const old = root.querySelector('#dl-old');
    old.innerHTML = page.date === dayKey() ? '' : `<div class="notice row between"><span>This is the page for <b>${esc(shortDay(page.date))}</b>.</span><button data-dl="day" data-day="${dayKey()}">Go to today</button></div>`;
  }
  // The first thing written on a line puts the time beside it
  function wrote(i) {
    const r = page.rows[i];
    if (!has(r.time) && rowUsed(r) && page.date === dayKey() && !r.timed) { r.time = clock(); row(i, 'time').value = r.time; }
    if (rowUsed(r)) r.timed = true; // rubbing the time out leaves it out
    if (growRows(page)) {
      root.querySelector('#dl-rows').insertAdjacentHTML('beforeend', rowHTML(page.rows.at(-1), page.rows.length - 1));
      if (!root.querySelector(`.lv-x[data-i="${i}"]`)) row(i, 'where').insertAdjacentHTML('afterend', `<button class="lv-x no-print" data-dl="del-row" data-i="${i}" aria-label="Remove line ${i + 1}">✕</button>`);
      root.querySelectorAll(`[data-dlr="${page.rows.length - 1}"]`).forEach(fit);
    }
  }

  root.addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset.dlk) page[el.dataset.dlk] = el.value;
    else if (el.dataset.dlr) { const i = +el.dataset.dlr; page.rows[i][el.dataset.f] = el.value; if (el.dataset.f !== 'time') wrote(i); }
    else return;
    if (el.tagName === 'TEXTAREA') fit(el);
    keep(); results();
  });
  root.addEventListener('change', (e) => { if (e.target.id === 'dl-pick' && e.target.value) { day = e.target.value; again(); } });
  root.addEventListener('keydown', (e) => {
    const el = e.target;
    if (e.key !== 'Enter' || !el.closest('.lv-page') || el.tagName === 'BUTTON') return;
    e.stopPropagation(); // the level run's Enter order doesn't apply on this page
    // Problems and Left to do are lists, so Enter starts a new line there; elsewhere it moves on
    if (['problems', 'left'].includes(el.dataset.dlk)) return;
    e.preventDefault();
    const box = [...book.querySelectorAll('textarea, input')].filter((x) => x.dataset.f !== 'time');
    box[box.indexOf(el) + 1]?.focus();
  });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-dl]');
    if (!b) return;
    switch (b.dataset.dl) {
      case 'chip': {
        let i = page.rows.findIndex((r) => !rowUsed(r));
        if (i < 0) i = page.rows.length - 1;
        page.rows[i].what = b.dataset.what; row(i, 'what').value = b.dataset.what;
        wrote(i); keep(); results(); fit(row(i, 'what')); row(i, 'qty').focus();
        break;
      }
      case 'del-row': {
        const i = +b.dataset.i;
        if (rowUsed(page.rows[i]) && !b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Remove?'; b.classList.add('danger'); break; }
        page.rows.splice(i, 1); keep(); again(); break;
      }
      case 'day': day = b.dataset.day; again(); window.scrollTo(0, 0); break;
      case 'copy': copy(layoutText(job, page), 'Report copied'); break;
      case 'ask-del':
        b.outerHTML = `<span class="row"><span class="small">Delete the page for ${esc(shortDay(page.date))}?</span><button class="primary" data-dl="del">Yes, delete</button><button data-dl="keep">Cancel</button></span>`; break;
      case 'keep': again(); break;
      case 'del': job.layouts = job.layouts.filter((p) => p !== page); draft = null; save(true); toast('Page deleted'); again(); break;
      default: break;
    }
  });
  // Coming back to the app, or a change of width or font, needs another look at the page
  const onShow = () => { if (root.isConnected) dated(); else document.removeEventListener('visibilitychange', onShow); };
  document.addEventListener('visibilitychange', onShow);
  let width = 0;
  new ResizeObserver(([x]) => { if (x.contentRect.width !== width) { width = x.contentRect.width; fitAll(); } }).observe(book);
  document.fonts?.ready.then(() => { if (root.isConnected) fitAll(); });
  dated(); results(); fitAll();
}
