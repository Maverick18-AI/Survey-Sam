// Daily field notes screens, construction layout and topographical (SHEETS in layout.js): one page of the field book per day, typed straight on
// the page like the level run. Totals and hours fill in, and a new line appears as
// each one is used. Pages live on the job, so they go in the job backup.
import {
  SHEETS, dayKey, clock, newLayoutPage, previousPage, growRows, rowUsed, growSetups, setupUsed,
  hoursText, photosOn, longDay, shortDay, layoutText,
} from './layout.js';
import { layoutReport, pdfName } from './reports.js';
import * as live from './live-sheet.js';
import { formatLatLon, accuracyText, mapsUrl } from './geo.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const has = (v) => v != null && String(v).trim() !== '';

export const layoutIcon = '<svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><path d="M5 23V9.5L14 4l9 5.5V23" fill="none" stroke="currentColor" stroke-width="1.8" stroke-dasharray="3 2.4" stroke-linejoin="round"/><path d="M3 23h22" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M14 25V11" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><path d="M14 11h7l-2 2.5 2 2.5h-7z" fill="currentColor"/></svg>';

let day = '';     // the day on the screen; a tile always opens today
let draft = null; // a page nothing has been written on yet, so just looking never saves one
let gpsFailed = false; // said once, not on every line
let current = null; // { job, page, sheet } on the screen, for the PDF

function pageFor(job, sheet, date) {
  const pages = job[sheet.list], saved = pages.find((p) => p.date === date);
  if (saved) return saved;
  if (draft?.pages !== pages || draft.page.date !== date) draft = { pages, page: newLayoutPage(date, pages) };
  return draft.page;
}

export function layoutPdf(job, o) {
  if (current?.job !== job) return null;
  const { page, sheet } = current;
  return [layoutReport(job, page, { ...o, sheet }), pdfName(sheet.file, page.date)];
}

/** Where the phone was when a line was started, as a pin that opens the map. */
const geoHTML = (r, units) => (r.geo ? `<a href="${esc(mapsUrl(r.geo))}" target="_blank" rel="noopener" title="${esc(`${formatLatLon(r.geo, 5)} ${accuracyText(r.geo, units)}`)}" aria-label="Open this line's location in Maps"><svg width="15" height="15" viewBox="0 0 14 14" aria-hidden="true"><path d="M7 13s4.5-4.6 4.5-7.6a4.5 4.5 0 0 0-9 0C2.5 8.4 7 13 7 13z" fill="currentColor"/><circle cx="7" cy="5.4" r="1.7" fill="#f7f4e4"/></svg></a>` : '');

/** One line of work: time, what, how many, and where and how it was marked. */
function rowHTML(r, i, sheet, units) {
  const box = (f, cls, label, ph) => `<textarea rows="1" id="dl${i}-${f}" class="${cls}" data-dlr="${i}" data-f="${f}" placeholder="${ph}" aria-label="${label}, line ${i + 1}" autocomplete="off" enterkeyhint="next">${esc(r[f])}</textarea>`;
  return `<div class="dl-row">
    ${box('time', 'd-time', 'Time', '')}${box('what', 'd-what', sheet.work, sheet.work)}${box('qty', 'd-qty', sheet.qty, sheet.qty)}
    ${box('where', 'd-where', sheet.where, sheet.where)}
    ${sheet.gps ? `<div class="d-geo" id="dl${i}-geo">${geoHTML(r, units)}</div>` : ''}
    ${rowUsed(r) ? `<button class="lv-x no-print" data-dl="del-row" data-i="${i}" aria-label="Remove line ${i + 1}">✕</button>` : ''}
  </div>`;
}

/**
 * ctx: { kind: 'layout' | 'topo', job, save, toast, copy }, and for topo gps() (a promise of
 * a location, or null when tagging is off) and extra() (more panels for the foot of the screen).
 */
/** One setup: where the instrument was, and what the setup checked to. */
const setupHTML = (s, i) => `<div class="dl-setup">${[['on', 'Station, backsight'], ['h', 'Horiz.'], ['v', 'Elev.']].map(([f, label]) =>
  `<textarea rows="1" data-dls="${i}" data-f="${f}" placeholder="${label}" aria-label="${f === 'on' ? label : `${label} residual`}, setup ${i + 1}" autocomplete="off" enterkeyhint="next"${f === 'on' ? '' : ' inputmode="text"'}>${esc(s[f])}</textarea>`).join('')}</div>`;

export function renderLayout($main, ctx) {
  const { job, save, toast, copy } = ctx, sheet = SHEETS[ctx.kind], list = sheet.list;
  if (!Array.isArray(job[list])) job[list] = [];
  if (document.getElementById('layout-view')?.dataset.kind !== sheet.id || !day) day = dayKey();
  const page = pageFor(job, sheet, day);
  growRows(page);
  if (sheet.setups) growSetups(page);
  current = { job, page, sheet };
  const before = previousPage(job[list], page.date);
  const field = (k, label, ph = '') => `<label class="dl-line"><span>${label}</span><textarea rows="1" data-dlk="${k}" placeholder="${ph}" autocomplete="off">${esc(page[k])}</textarea></label>`;
  const days = job[list].map((p) => p.date).filter((d) => d !== dayKey()).sort().reverse().slice(0, 7);

  $main.innerHTML = `<div class="stack lv dl dl-${esc(sheet.id)}" id="layout-view" data-kind="${esc(sheet.id)}">
    <div id="dl-old"></div>
    <div class="fb">
      <div class="fb-leaf fb-l" aria-hidden="true"></div><div class="fb-leaf fb-r" aria-hidden="true"></div>
      <div class="lv-page">
        <div class="dl-two">
          <h1 class="dl-title">${esc(sheet.title)}</h1>
          <div class="dl-sub">${esc([job.quick ? '' : job.name, longDay(page.date)].filter(Boolean).join(', '))}</div>
        </div>
        <div class="dl-two">
          <div>${sheet.head.slice(0, 3).map((h) => field(...h)).join('')}</div>
          <div>${sheet.head.slice(3).map((h) => field(...h)).join('')}
            <div class="dl-line dl-site"><span>On site</span><div><input data-dlk="start" value="${esc(page.start)}" placeholder="Start" aria-label="Start time" autocomplete="off"><i>to</i><input data-dlk="finish" value="${esc(page.finish)}" placeholder="Finish" aria-label="Finish time" autocomplete="off"><b id="dl-hr"></b></div></div>
          </div>
        </div>
        ${before && has(before.left) ? `<div class="dl-from">Left from ${esc(shortDay(before.date))}: ${esc(before.left)}</div>` : ''}
        ${sheet.setups ? `<div class="dl-setups"><div class="dl-setup dl-cols"><span>Setup residuals</span><span>Horiz.</span><span>Elev.</span></div>
          <div id="dl-setups">${page.setups.map(setupHTML).join('')}</div></div>` : ''}
        <div class="dl-table">
          <div class="dl-rules" aria-hidden="true"><i></i><i></i></div>
          <div class="dl-row dl-cols"><span class="d-time">Time</span><span class="d-what">${sheet.work}</span><span class="d-qty">${sheet.qty}</span><span class="d-where">${sheet.where}</span></div>
          <div id="dl-rows">${page.rows.map((r, i) => rowHTML(r, i, sheet, job.units)).join('')}</div>
        </div>
        <div class="dl-two dl-foot">
          <div><div class="dl-line"><span>Total</span><div id="dl-total"></div></div>
            ${sheet.next ? '<div class="dl-line"><span>Next pt</span><div id="dl-next"></div></div>' : ''}
            <div class="dl-line" id="dl-ph"></div></div>
          <div>${field('problems', 'Problems')}${field('left', sheet.left)}</div>
        </div>
        ${sheet.notes ? `<div class="dl-more">${field('notes', 'Notes', 'Anything else')}</div>` : ''}
      </div>
    </div>
    <div class="lv-bar stuck no-print">
      <div class="dl-chips" role="group" aria-label="Add a line of work">${sheet.chips.map((c) => `<button class="chip" data-dl="chip" data-what="${esc(c)}">+ ${esc(c)}</button>`).join('')}</div>
    </div>
    <div class="row no-print">
      <button class="primary" data-act="pdf" data-kind="${esc(sheet.id)}">Save PDF</button>
      <button data-dl="copy">Copy report</button>
    </div>
    <div class="panel stack no-print" style="gap:10px"><h3 style="margin:0">Other days</h3>
      <div class="row" style="gap:6px">${[dayKey(), ...days].map((d) => `<button class="chip" data-dl="day" data-day="${esc(d)}" aria-pressed="${d === page.date}">${d === dayKey() ? 'Today' : esc(shortDay(d))}</button>`).join('')}</div>
      <div class="row between"><label style="width:180px">Pick a date<input type="date" id="dl-pick" value="${esc(page.date)}"></label>
        ${job[list].includes(page) ? '<button class="danger ghost" data-dl="ask-del">Delete this page</button>' : ''}</div>
    </div>
    ${ctx.extra?.() || ''}
  </div>`;

  const root = $main.querySelector('#layout-view'), book = root.querySelector('.lv-page');
  const again = () => renderLayout($main, ctx);
  const keep = () => { if (!job[list].includes(page)) { job[list].push(page); draft = null; } save(); };
  const row = (i, f) => root.querySelector(`#dl${i}-${f}`);

  // A box grows by whole ruled lines, so the writing stays on them
  const fit = (el) => {
    const rule = parseFloat(getComputedStyle(el).lineHeight);
    el.style.height = `${rule}px`;
    el.style.height = `${Math.max(el.dataset.dlk === 'notes' ? 4 : 1, Math.round(el.scrollHeight / rule)) * rule}px`;
  };
  const fitAll = () => book.querySelectorAll('textarea').forEach(fit);

  function results() {
    const put = (sel, k, v) => { root.querySelector(sel).innerHTML = live.sheetVal(k, v); };
    put('#dl-total', 'total', sheet.totals(page));
    if (sheet.next) put('#dl-next', 'next', sheet.next(page, before));
    put('#dl-hr', 'hr', hoursText(page));
    const n = photosOn(job, page.date);
    root.querySelector('#dl-ph').innerHTML = n ? `<span>Photos</span><div>${n} in Site photos</div>` : '';
    live.flashSheet(book, `${sheet.id}:${page.id}`);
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
    if (!r.timed && rowUsed(r) && page.date === dayKey()) locate(r);
    if (rowUsed(r)) r.timed = true; // rubbing the time out leaves it out
    if (growRows(page)) {
      root.querySelector('#dl-rows').insertAdjacentHTML('beforeend', rowHTML(page.rows.at(-1), page.rows.length - 1, sheet, job.units));
      if (!root.querySelector(`.lv-x[data-i="${i}"]`)) row(i, 'where').insertAdjacentHTML('afterend', `<button class="lv-x no-print" data-dl="del-row" data-i="${i}" aria-label="Remove line ${i + 1}">✕</button>`);
      root.querySelectorAll(`[data-dlr="${page.rows.length - 1}"]`).forEach(fit);
    }
  }

  // Tag a new line with where the phone is, without getting in the way of the typing
  function locate(r) {
    ctx.gps?.()?.then((g) => {
      r.geo = g;
      save();
      const i = page.rows.indexOf(r), el = i >= 0 && root.isConnected && root.querySelector(`#dl${i}-geo`);
      if (el) el.innerHTML = geoHTML(r, job.units);
    }).catch((e) => { if (!gpsFailed) toast(`Notes are saving without a location. ${e.message}`); gpsFailed = true; });
  }

  root.addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset.dlk) page[el.dataset.dlk] = el.value;
    else if (el.dataset.dls) {
      const i = +el.dataset.dls;
      page.setups[i][el.dataset.f] = el.value;
      if (i === page.setups.length - 1 && setupUsed(page.setups[i])) {
        page.setups.push({ on: '', h: '', v: '' });
        root.querySelector('#dl-setups').insertAdjacentHTML('beforeend', setupHTML(page.setups[i + 1], i + 1));
        root.querySelectorAll(`[data-dls="${i + 1}"]`).forEach(fit);
      }
    } else if (el.dataset.dlr) { const i = +el.dataset.dlr; page.rows[i][el.dataset.f] = el.value; if (el.dataset.f !== 'time') wrote(i); }
    else return;
    if (el.tagName === 'TEXTAREA') fit(el);
    keep(); results();
  });
  root.addEventListener('change', (e) => { if (e.target.id === 'dl-pick' && e.target.value) { day = e.target.value; again(); } });
  root.addEventListener('keydown', (e) => {
    const el = e.target;
    if (e.key !== 'Enter' || !el.closest('.lv-page') || el.tagName === 'BUTTON') return;
    e.stopPropagation(); // the level run's Enter order doesn't apply on this page
    // Problems, Left to do and Notes are lists, so Enter starts a new line there; elsewhere it moves on
    if (['problems', 'left', 'notes'].includes(el.dataset.dlk)) return;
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
      case 'copy': copy(layoutText(job, page, sheet), 'Report copied'); break;
      case 'ask-del':
        b.outerHTML = `<span class="row"><span class="small">Delete the page for ${esc(shortDay(page.date))}?</span><button class="primary" data-dl="del">Yes, delete</button><button data-dl="keep">Cancel</button></span>`; break;
      case 'keep': again(); break;
      case 'del': job[list] = job[list].filter((p) => p !== page); draft = null; save(true); toast('Page deleted'); again(); break;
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
