// Boundary notes screen: a monument per corner, with photos, a description built
// from taps, and the shot in the job's points or an imported CSV that it matches.
// Kept apart from app.js (like grade-view.js), so app.js only needs a tile, a route,
// a PDF hook and the photo saver it already has.
//
// Buttons use data-m (not data-act) and inputs data-mf, so app.js's own $main
// handlers leave them alone.
import {
  STATUS, TYPES, SIZES, CAPS, CAP_COLORS, CONDITIONS, REL, newMonument, nextMonName, monPhotos, monGeo,
  geoRefFor, nearestShots, guessZone, calcOffset, offsetText, describe, statusLabel, heldText, monumentsToCSV, isMonumentCode,
} from './monuments.js';
import { ZONES, GRID_UNITS } from './spcs.js';
import { formatLatLon, accuracyText, sourceText, mapsUrl, directionsUrl, isRough, cleanFix, parseLatLon } from './geo.js';
import { fixed } from './num.js';
import * as live from './live-sheet.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const has = (v) => v != null && String(v).trim() !== '';

export const monumentsIcon = `<svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><path d="M9 25h10M11 25l1-13h4l1 13" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><ellipse cx="14" cy="11" rx="4" ry="1.6" fill="currentColor"/><path d="M14 3v5M11 5.5l3-2.5 3 2.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const CSS = `
#mon-view .mon-list { display: grid; gap: 10px; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); }
#mon-view .mon-card { display: grid; grid-template-columns: 84px 1fr; gap: 10px; align-items: start; text-align: left; padding: 8px; font-weight: 400; }
#mon-view .mon-card img, #mon-view .mon-card .noimg { width: 84px; height: 84px; object-fit: cover; border-radius: 6px; background: var(--surface-2); display: grid; place-items: center; color: var(--muted); font-size: .75rem; }
#mon-view .mon-card .title { font-weight: 700; }
#mon-view .st { display: inline-block; font-size: .72rem; font-weight: 700; text-transform: uppercase; letter-spacing: .03em; padding: 1px 7px; border-radius: 999px; background: var(--surface-2); color: var(--ink); }
#mon-view .st.found, #mon-view .st.set, #mon-view .st.reset { background: var(--good-soft); color: var(--good); }
#mon-view .st.notfound, #mon-view .st.destroyed { background: var(--warn-soft); color: var(--warn); }
#mon-view .chips { display: flex; flex-wrap: wrap; gap: 6px; }
#mon-view .chips .chip { min-height: 34px; padding: 4px 11px; }
#mon-view .strip { display: flex; gap: 8px; overflow-x: auto; padding-bottom: 4px; }
#mon-view .strip button { flex: none; padding: 0; width: 112px; height: 112px; overflow: hidden; border-radius: 8px; }
#mon-view .strip img { width: 100%; height: 100%; object-fit: cover; display: block; }
#mon-view .cands { display: grid; gap: 6px; }
#mon-view .cand { display: flex; gap: 10px; align-items: center; justify-content: space-between; padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); }
#mon-view .cand.on { border-color: var(--accent); box-shadow: inset 4px 0 0 var(--accent); }
#mon-view .cand .d { font-family: var(--f-data); font-weight: 700; white-space: nowrap; }
#mon-view .code { font-size: .7rem; font-weight: 700; padding: 1px 6px; border-radius: 999px; background: var(--good-soft); color: var(--good); }
#mon-view .gap.good { color: var(--good); font-weight: 700; }
#mon-view .gap.warn { color: var(--warn); font-weight: 700; }
#mon-view .sentence { font-family: var(--f-body); font-size: 1rem; font-weight: 600; padding: 2px 0 2px 10px; border-left: 4px solid var(--accent); }
#mon-view .mono { font-family: var(--f-data); }
`;

function ensureCss() {
  if (document.getElementById('mon-css')) return;
  const s = document.createElement('style');
  s.id = 'mon-css'; s.textContent = CSS;
  document.head.appendChild(s);
}

const pin = '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" class="pin"><path d="M7 13s4.5-4.6 4.5-7.6a4.5 4.5 0 0 0-9 0C2.5 8.4 7 13 7 13z" fill="currentColor"/><circle cx="7" cy="5.4" r="1.7" fill="var(--surface)"/></svg>';

/** For the Save PDF dialog: true when there is something to print. */
export const hasMonuments = (job) => (job.monuments || []).length > 0;

/**
 * ctx = { job, state (ui), save(now), toast, offerFile, openPdf, inFrame,
 *         addPhotos(files, { fromCamera, tag, caption }) -> Promise<photo records>,
 *         showPhoto(id), loadThumbs(root), isLocating(id), getFix(), findPoint, allPoints }
 */
export function renderMonuments($main, ctx) {
  ensureCss();
  const { job: j, state: ui } = ctx;
  j.monuments = j.monuments || [];
  j.geoRef = j.geoRef || {};
  const u = j.units === 'm' ? 'm' : 'ft';
  const near = u === 'm' ? 30 : 100;      // list shots within this of the photo
  const autoWithin = u === 'm' ? 10 : 35; // pick a monument shot by itself within this
  const goodGap = u === 'm' ? 10 : 30;
  const cur = () => j.monuments.find((m) => m.id === ui.monId);
  const again = () => renderMonuments($main, ctx);

  // Keep focus and the caret when the screen redraws (a photo's location can arrive while typing).
  const active = document.activeElement;
  const keep = active && $main.contains(active) && active.id ? { id: active.id, s: active.selectionStart, e: active.selectionEnd } : null;

  const m = cur();
  $main.innerHTML = `<div class="stack" id="mon-view">${m ? editorHTML(m) : listHTML()}</div>`;
  const root = $main.querySelector('#mon-view');
  ctx.loadThumbs(root);
  if (m) live.flashSheet(root.querySelector('#mon-derived'), `mon:${m.id}`);
  if (keep) {
    const el = document.getElementById(keep.id);
    if (el) { el.focus(); try { if (keep.s != null) el.setSelectionRange(keep.s, keep.e); } catch {} }
  }

  // ---------- list ----------
  function setupHTML() {
    const r = j.geoRef;
    const ref = geoRefFor(j, ctx.findPoint);
    const pts = ctx.allPoints(j).filter((p) => has(p.n) && has(p.e));
    const anyGeo = j.monuments.some((x) => monGeo(j, x));
    const opts = ZONES.map((z) => `<option value="${z.code}" ${r.mode === 'spc' && +r.zone === z.code ? 'selected' : ''}>${esc(z.name)}</option>`).join('');
    const status = ref ? `<p class="small" style="margin:0"><b>Matching with:</b> ${esc(ref.label)}</p>`
      : `<p class="small muted" style="margin:0">${r.mode === 'spc' ? 'Pick a zone.' : 'Match one or two monuments to their shot by hand and the rest are suggested from their photos, or pick your state plane zone if your points are on state plane.'}</p>`;
    return `<details class="panel" ${ref ? '' : 'open'}>
      <summary><b>Match photos to shots</b> <span class="small muted">${ref ? esc(ref.kind === 'spc' ? ref.zone.name : 'fitted') : 'set up once per job'}</span></summary>
      <div class="stack" style="gap:10px;margin-top:10px">
        <p class="small muted" style="margin:0">A photo's lat/long is turned into a northing and easting so it can be matched to the nearest shot in Points or an imported CSV. Phone GPS is good to about 3 to 15 m (10 to 50 ft), so the closest shots are offered and you pick.</p>
        <div class="grid2">
          <label>Your points are on<select id="mon-zone" data-mf="zone"><option value="">Local or assumed coordinates (fit from matched monuments)</option><optgroup label="State plane (NAD83)">${opts}</optgroup></select></label>
          ${r.mode === 'spc' ? `<label>Grid units<select id="mon-units" data-mf="units">${Object.entries(GRID_UNITS).map(([k, l]) => `<option value="${k}" ${(r.units || (u === 'm' ? 'm' : 'usft')) === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>` : ''}
        </div>
        ${status}
        <div class="row" style="gap:8px">
          <button data-m="guess" ${anyGeo && pts.length ? '' : 'disabled'}>Find my zone from the photos</button>
          <span class="small muted">${!pts.length ? 'Import your CSV in File Explorer or add points first.' : !anyGeo ? 'Needs a monument photo with a location.' : 'Tries every zone and keeps the one where photos land on shots.'}</span>
        </div>
      </div>
    </details>`;
  }

  function cardHTML(x) {
    const ph = monPhotos(j, x)[0];
    const p = has(x.pt) ? ctx.findPoint(j, x.pt) : null;
    return `<button class="card mon-card" data-m="open" data-id="${esc(x.id)}">
      ${ph ? `<img data-thumb="${esc(ph.id)}" alt="">` : '<span class="noimg">No photo</span>'}
      <span class="stack" style="gap:3px">
        <span class="row between" style="gap:6px"><span class="title">${esc(x.name || 'Monument')}${has(x.pt) ? ` · pt ${esc(x.pt)}` : ''}</span><span class="st ${esc(x.status)}">${esc(statusLabel(x.status))}</span></span>
        <span class="small">${esc(describe(x, u))}</span>
        <span class="small muted">${p ? esc(p.desc || '') : has(x.pt) ? '<span class="warn-text">Point not found</span>' : 'No shot matched yet'}${heldText(x.held) ? ` · ${heldText(x.held)}` : ''}</span>
      </span></button>`;
  }

  function listHTML() {
    const list = [...j.monuments].reverse();
    return `
      <div><div class="eyebrow">Boundary notes</div><h1>Monuments</h1></div>
      <div class="panel stack" style="gap:10px">
        <div class="row">
          <label class="btn primary" style="flex-direction:row;font-size:1rem;color:var(--accent-ink)">Take photo of a monument<input id="mon-camera" type="file" accept="image/*" capture="environment" hidden></label>
          <label class="btn" style="flex-direction:row;font-size:1rem;color:var(--ink)">Choose photo<input id="mon-pick" type="file" accept="image/*" hidden></label>
          <button class="ghost" data-m="new">+ Without a photo</button>
          <span class="small muted" id="mon-status"></span>
        </div>
        <p class="hint" style="margin:0">Each photo starts a new monument. Its lat/long (from the picture, or the phone when you take it here) finds the matching shot. Photos also go in Site photos, tagged with the point.</p>
      </div>
      ${setupHTML()}
      <div class="panel stack" style="gap:8px">
        <div class="row between"><b>Shots near me</b><button data-m="near-me">${pin}Find shots near me</button></div>
        <div id="mon-near">${ui.monNear ? nearHTML(ui.monNear) : '<p class="small muted" style="margin:0">Lists the shots closest to where you stand, monument codes first, with directions when your points are on state plane. Handy when searching for a corner.</p>'}</div>
      </div>
      ${list.length ? `<div class="row"><button data-m="csv">${ctx.inFrame ? 'Get' : 'Download'} monuments (CSV)</button><button data-m="pdf">Monuments PDF</button></div>
        <div class="mon-list">${list.map(cardHTML).join('')}</div>` : '<p class="muted">No monuments yet. Take a photo of one to start.</p>'}`;
  }

  function nearHTML(n) {
    if (n.err) return `<p class="small warn-text" style="margin:0">${esc(n.err)}</p>`;
    const ref = geoRefFor(j, ctx.findPoint);
    if (!ref) return '<p class="small muted" style="margin:0">Set up “Match photos to shots” first.</p>';
    const q = ref.toGrid(n.lat, n.lon);
    const c = nearestShots(ctx.allPoints(j), q, { limit: 40, within: near * 5 });
    const shots = [...c.filter((x) => x.mon), ...c.filter((x) => !x.mon)].slice(0, 8);
    if (!shots.length) return `<p class="small muted" style="margin:0">No shots within ${near * 5} ${u} of you (${esc(formatLatLon(n, 5))}, ${esc(accuracyText(n, u))}).</p>`;
    return `<p class="small muted" style="margin:0 0 6px">You are at ${esc(formatLatLon(n, 5))} ${esc(accuracyText(n, u))}.</p><div class="cands">${shots.map((s) => {
      const g = ref.toGeo ? ref.toGeo(Number(s.p.n), Number(s.p.e)) : null;
      return `<div class="cand"><span><b>${esc(s.p.name)}</b> ${s.mon ? '<span class="code">MON</span> ' : ''}<span class="small">${esc(s.p.desc || '')}</span>${s.p.file ? `<br><span class="small muted">${esc(s.p.file)}</span>` : ''}</span>
        <span class="row" style="gap:6px;flex-wrap:nowrap"><span class="d">${fixed(s.dist, 0)} ${u}</span>${g ? `<a class="btn" href="${esc(directionsUrl(g))}" target="_blank" rel="noopener">Go</a>` : ''}</span></div>`;
    }).join('')}</div>`;
  }

  // ---------- one monument ----------
  function chips(field, values, value) {
    return `<div class="chips">${values.map((v) => `<button type="button" class="chip" data-m="chip" data-f="${field}" data-v="${esc(v)}" aria-pressed="${String(value || '').toLowerCase() === v.toLowerCase()}">${esc(v)}</button>`).join('')}</div>`;
  }
  function segHTML(field, options, value) {
    return `<div class="seg" role="group">${options.map(([v, l]) => `<button type="button" data-m="seg" data-f="${field}" data-v="${v}" aria-pressed="${String(v) === String(value)}">${esc(l)}</button>`).join('')}</div>`;
  }

  function matchHTML(x) {
    const g = monGeo(j, x);
    const ref = geoRefFor(j, ctx.findPoint, { skip: x.id });
    const p = has(x.pt) ? ctx.findPoint(j, x.pt) : null;
    const q = g && ref ? ref.toGrid(g.lat, g.lon) : null;
    const out = [];
    if (p) {
      const gap = q ? Math.hypot(Number(p.n) - q.n, Number(p.e) - q.e) : NaN;
      out.push(`<div class="cand on"><span><b>Point ${esc(p.name)}</b> <span class="small">${esc(p.desc || '')}</span><br>
        <span class="small mono">N ${esc(fixed(Number(p.n), j.coordDecimals ?? 3))} · E ${esc(fixed(Number(p.e), j.coordDecimals ?? 3))}${has(p.z) ? ` · Z ${esc(fixed(Number(p.z), j.coordDecimals ?? 3))}` : ''}</span>
        <br><span class="small muted">${p.file ? `From ${esc(p.file)}` : 'From Points'}${x.ptAuto && String(x.ptAuto) === String(x.pt) ? ' · picked automatically as the closest monument shot, check it' : ''}</span></span>
        ${Number.isFinite(gap) ? `<span class="gap ${gap <= goodGap ? 'good' : 'warn'}" title="Distance from the photo's location to this shot">${fixed(gap, 0)} ${u}<br><span class="small">${gap <= goodGap ? 'from photo' : 'far, check'}</span></span>` : ''}</div>`);
    } else if (has(x.pt)) out.push(`<p class="small warn-text" style="margin:0">Point ${esc(x.pt)} is not in Points or any imported file.</p>`);
    if (!g) out.push('<p class="small muted" style="margin:0">No location yet. Add a photo that has one, or use your location below.</p>');
    else if (!ref) out.push('<p class="small muted" style="margin:0">To suggest shots, set up “Match photos to shots” on the Monuments list (pick a state plane zone, or match a monument or two by hand).</p>');
    else {
      const c = nearestShots(ctx.allPoints(j), q, { limit: 12, within: near }).filter((s) => String(s.p.name) !== String(x.pt));
      const shots = [...c.filter((s) => s.mon), ...c.filter((s) => !s.mon)].slice(0, 5);
      out.push(shots.length ? `<span class="eyebrow">${p ? 'Other shots near the photo' : 'Closest shots to the photo'}</span><div class="cands">${shots.map((s) => `
        <div class="cand"><span><b>${esc(s.p.name)}</b> ${s.mon ? '<span class="code">MON</span> ' : ''}<span class="small">${esc(s.p.desc || '')}</span>${s.p.file ? `<br><span class="small muted">${esc(s.p.file)}</span>` : ''}</span>
        <span class="row" style="gap:8px;flex-wrap:nowrap"><span class="d">${fixed(s.dist, 0)} ${u}</span><button class="primary" data-m="use" data-pt="${esc(s.p.name)}">Use</button></span></div>`).join('')}</div>`
        : `<p class="small muted" style="margin:0">No shots within ${near} ${u} of the photo. Check the zone, or type the point number above.</p>`);
      if (ref.kind === 'fit' && ref.fit.n === 1) out.push('<p class="hint" style="margin:0">Matched from one monument only, assuming grid north is true north. Match a second monument for a better fit.</p>');
    }
    return out.join('');
  }

  function derivedHTML(x) {
    const o = calcOffset(j, x, ctx.findPoint);
    // The monument's field note, filling in as the description is picked and typed
    const v = live.sheetVal, t = (s) => String(s ?? '').trim();
    const g = monGeo(j, x);
    return `<div class="row between"><span class="eyebrow">Field note</span><span class="small muted">Fills in as you type</span></div>
      <div class="paper">
        ${live.sheetHead(`${t(x.name) || 'Monument'}${has(x.pt) ? ` · pt ${t(x.pt)}` : ''}`, live.sheetJobLine(j, [statusLabel(x.status)]))}
        <div class="sentence" id="mon-sentence" data-k="sen">${esc(describe(x, u))}</div>
        <div class="paper-grid" style="margin-top:6px">
          <span>Held</span>${v('held', heldText(x.held))}
          <span>Calc. point</span>${v('calc', t(x.calc))}
          ${has(x.calc) ? `<span>Off calc.</span>${o ? v('off', offsetText(o, u, j.dirMode)) : '<span class="small muted">Needs both the shot and the calculated point to have coordinates.</span>'}` : ''}
          <span>Lat/long</span>${v('geo', g ? formatLatLon(g, 6) : '')}
        </div>
        <div class="paper-notes"><span>Notes</span>${v('notes', t(x.notes), { wide: true })}</div>
      </div>`;
  }

  function editorHTML(x) {
    const pics = monPhotos(j, x);
    const g = monGeo(j, x);
    const locating = pics.some((ph) => ctx.isLocating(ph.id));
    const val = (f) => esc(x[f] || '');
    return `
      <div class="row between"><button class="ghost" data-m="back">‹ All monuments</button><span class="st ${esc(x.status)}">${esc(statusLabel(x.status))}</span></div>
      <div><div class="eyebrow">Boundary notes</div><h1 id="mon-h">${esc(x.name || 'Monument')}${has(x.pt) ? ` · pt ${esc(x.pt)}` : ''}</h1></div>
      <div class="panel stack" style="gap:10px">
        <div class="grid2">
          <label>Monument<input id="mon-name" data-mf="name" value="${val('name')}"></label>
          <label>Shot (point #) <span class="hint">From Points or a CSV</span><input id="mon-pt" data-mf="pt" list="mon-pts" value="${val('pt')}" autocomplete="off"></label>
        </div>
        <datalist id="mon-pts">${ctx.allPoints(j).filter((p) => isMonumentCode(p.desc)).concat(ctx.allPoints(j).filter((p) => !isMonumentCode(p.desc))).slice(0, 400).map((p) => `<option value="${esc(p.name)}">${esc([p.desc, p.file].filter(Boolean).join(' · '))}</option>`).join('')}</datalist>
        <div id="mon-match" class="stack" style="gap:8px">${matchHTML(x)}</div>
      </div>

      <div class="panel stack" style="gap:10px">
        <span class="eyebrow">Photos</span>
        ${pics.length ? `<div class="strip">${pics.map((ph) => `<button data-m="photo" data-id="${esc(ph.id)}" aria-label="Open photo"><img data-thumb="${esc(ph.id)}" alt="${esc(ph.caption || 'Monument photo')}"></button>`).join('')}</div>` : ''}
        <div class="row">
          <label class="btn" style="flex-direction:row;font-size:1rem;color:var(--ink)">Take photo<input id="mon-add-camera" type="file" accept="image/*" capture="environment" hidden></label>
          <label class="btn" style="flex-direction:row;font-size:1rem;color:var(--ink)">Choose photos<input id="mon-add-pick" type="file" accept="image/*" multiple hidden></label>
          <span class="small muted" id="mon-status"></span>
        </div>
        <span class="eyebrow">Location</span>
        ${locating ? '<p class="small muted" style="margin:0">Getting location…</p>' : g ? `<div class="geo-line small">${pin}<span class="mono">${esc(formatLatLon(g, 6))}</span> <span class="${isRough(g) ? 'warn' : 'muted'}">${esc(accuracyText(g, u))}${isRough(g) ? ' rough' : ''}</span> <span class="muted">${esc(sourceText(g))}</span></div>
          <div class="row"><a class="btn" href="${esc(mapsUrl(g))}" target="_blank" rel="noopener">Open in Maps</a><a class="btn" href="${esc(directionsUrl(g))}" target="_blank" rel="noopener">Directions</a></div>` : '<p class="small warn-text" style="margin:0">No location. Photos that have one set it, or use where you stand.</p>'}
        ${pics.some((ph) => ph.geo) ? '' : `<div class="row" style="gap:8px;align-items:flex-end">
          <label style="flex:1 1 220px">Lat/long <span class="hint">Decimal or DMS</span><input id="mon-geo" data-mf="geo" value="${esc(x.geo ? formatLatLon(x.geo) : '')}" autocomplete="off"></label>
          <button data-m="here">${pin}Use my location</button></div>`}
      </div>

      <div class="panel stack" style="gap:12px">
        <span class="eyebrow">Description</span>
        ${segHTML('status', STATUS, x.status)}
        <label>Type<input id="mon-type" data-mf="type" value="${val('type')}"></label>
        ${chips('type', TYPES, x.type)}
        <label>Size<input id="mon-size" data-mf="size" value="${val('size')}"></label>
        ${chips('size', SIZES, x.size)}
        <label>Cap<input id="mon-cap" data-mf="cap" value="${val('cap')}"></label>
        ${chips('cap', CAPS, x.cap)}
        ${has(x.cap) && x.cap !== 'None' ? `${chips('capColor', CAP_COLORS, x.capColor)}` : ''}
        <label>Stamped <span class="hint">Exactly as it reads</span><input id="mon-stamp" data-mf="stamp" value="${val('stamp')}" autocapitalize="characters"></label>
        <div class="row" style="gap:10px;align-items:flex-end">${segHTML('rel', REL, x.rel)}
          ${x.rel === 'above' || x.rel === 'below' ? `<label style="width:120px">How much (${u})<input id="mon-relamt" data-mf="relAmt" class="num" inputmode="decimal" value="${val('relAmt')}"></label>` : ''}</div>
        <span class="small muted">Condition</span>
        ${chips('cond', CONDITIONS, x.cond)}
        <div class="grid2">
          <div class="stack" style="gap:4px"><span class="small muted">Held for the boundary?</span>${segHTML('held', [['true', 'Held'], ['false', 'Not held'], ['', 'Not decided']], x.held == null ? '' : String(x.held))}</div>
          <label>Calculated position <span class="hint">Point # of the record or computed corner</span><input id="mon-calc" data-mf="calc" list="mon-pts" value="${val('calc')}" autocomplete="off"></label>
        </div>
        <label>Notes<textarea id="mon-notes" data-mf="notes" rows="3">${val('notes')}</textarea></label>
        <div id="mon-derived" class="stack" style="gap:6px">${derivedHTML(x)}</div>
        <div class="row"><button data-m="copy">Copy description</button></div>
      </div>
      <div class="row between"><span class="small muted">Deletes this monument. Its photos stay in Site photos.</span><button class="danger" data-m="del">Delete monument</button></div>`;
  }

  // ---------- wiring ----------
  const status = (t) => { const s = root.querySelector('#mon-status'); if (s) s.textContent = t; };
  const tagOf = (x) => String(x.pt || x.name || '').trim();

  async function addTo(x, files, fromCamera) {
    status('Saving photo…');
    const recs = await ctx.addPhotos(files, { fromCamera, tag: tagOf(x), caption: x.name || 'Monument' });
    x.photos = [...(x.photos || []), ...recs.map((r) => r.id)];
    ctx.save(true);
    again();
  }

  root.addEventListener('change', async (e) => {
    const el = e.target;
    if ((el.id === 'mon-camera' || el.id === 'mon-pick') && el.files?.length) {
      const x = newMonument(nextMonName(j.monuments));
      j.monuments.push(x); ui.monId = x.id;
      await addTo(x, [...el.files], el.id === 'mon-camera');
      return;
    }
    if ((el.id === 'mon-add-camera' || el.id === 'mon-add-pick') && el.files?.length) { await addTo(cur(), [...el.files], el.id === 'mon-add-camera'); return; }
    if (el.dataset.mf === 'zone') {
      if (el.value) j.geoRef = { mode: 'spc', zone: +el.value, units: j.geoRef.units || (u === 'm' ? 'm' : 'usft') };
      else j.geoRef = { mode: 'fit' };
      ui.monNear = null; ctx.save(true); again(); return;
    }
    if (el.dataset.mf === 'units') { j.geoRef.units = el.value; ctx.save(true); again(); }
  });

  root.addEventListener('input', (e) => {
    const el = e.target, f = el.dataset.mf, x = cur();
    if (!f || !x || f === 'zone' || f === 'units') return;
    if (f === 'geo') {
      const t = el.value.trim(), p = parseLatLon(t);
      el.setAttribute('aria-invalid', !!t && !p);
      if (!t) delete x.geo; else if (p) x.geo = cleanFix(p, { src: 'typed' });
    } else {
      const oldTag = tagOf(x);
      x[f] = el.value;
      // Keep the photos' tag in step with the point number, so Site photos still groups them.
      if (f === 'pt' || f === 'name') {
        const t = tagOf(x);
        monPhotos(j, x).forEach((ph) => { if (String(ph.tag || '').trim() === oldTag) ph.tag = t; });
        const h = root.querySelector('#mon-h'); if (h) h.textContent = `${x.name || 'Monument'}${has(x.pt) ? ` · pt ${x.pt}` : ''}`;
      }
    }
    ctx.save();
    if (f === 'pt' || f === 'geo') { const mm = root.querySelector('#mon-match'); if (mm) mm.innerHTML = matchHTML(x); }
    const d = root.querySelector('#mon-derived'); if (d) { d.innerHTML = derivedHTML(x); live.flashSheet(d, `mon:${x.id}`); }
  });

  root.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-m]');
    if (!b) return;
    const x = cur();
    switch (b.dataset.m) {
      case 'new': { const n = newMonument(nextMonName(j.monuments)); j.monuments.push(n); ui.monId = n.id; ctx.save(true); again(); break; }
      case 'open': ui.monId = b.dataset.id; ctx.save(); again(); window.scrollTo?.(0, 0); break;
      case 'back': ui.monId = null; ctx.save(); again(); break;
      case 'chip': {
        const f = b.dataset.f, v = b.dataset.v;
        x[f] = String(x[f] || '').toLowerCase() === v.toLowerCase() ? '' : v;
        if (f === 'cap' && (x.cap === 'None' || !x.cap)) x.capColor = '';
        ctx.save(); again(); break;
      }
      case 'seg': {
        const f = b.dataset.f, v = b.dataset.v;
        if (f === 'held') x.held = v === '' ? null : v === 'true';
        else if (f === 'rel') { x.rel = x.rel === v ? '' : v; if (v === 'flush') x.relAmt = ''; }
        else x[f] = v;
        ctx.save(); again(); break;
      }
      case 'use': {
        const oldTag = tagOf(x);
        x.pt = b.dataset.pt;
        monPhotos(j, x).forEach((ph) => { if (String(ph.tag || '').trim() === oldTag) ph.tag = tagOf(x); });
        ctx.save(true); again(); ctx.toast(`Matched to point ${x.pt}`); break;
      }
      case 'photo': ctx.showPhoto(b.dataset.id); break;
      case 'here': {
        b.disabled = true; b.lastChild.textContent = 'Getting location…';
        ctx.getFix().then((g) => { x.geo = g; ctx.save(true); again(); if (isRough(g)) ctx.toast(`Location is rough (${accuracyText(g, u)})`); })
          .catch((err) => { ctx.toast(err.message); b.disabled = false; b.lastChild.textContent = 'Use my location'; });
        break;
      }
      case 'near-me': {
        b.disabled = true; b.lastChild.textContent = 'Getting location…';
        ctx.getFix().then((g) => { ui.monNear = { lat: g.lat, lon: g.lon, acc: g.acc }; })
          .catch((err) => { ui.monNear = { err: err.message }; })
          .finally(() => { ctx.save(); again(); });
        break;
      }
      case 'guess': {
        const spots = j.monuments.map((m) => monGeo(j, m)).filter(Boolean);
        const best = guessZone(spots, ctx.allPoints(j));
        if (!best.length) { ctx.toast('No state plane zone puts the photos near your shots. Your points may be on local coordinates.'); break; }
        const top = best[0];
        j.geoRef = { mode: 'spc', zone: top.zone.code, units: top.units };
        ctx.save(true); again();
        ctx.toast(`${top.zone.name}${top.same.length ? ` (same grid as ${top.same.join(', ')})` : ''}, ${top.units === 'm' ? 'meters' : GRID_UNITS[top.units]}: photos land about ${fixed(top.dist / (u === 'm' ? 1 : 0.3048), 0)} ${u} from shots`);
        break;
      }
      case 'copy': {
        const o = calcOffset(j, x, ctx.findPoint);
        const text = [describe(x, u), o ? `Lies ${offsetText(o, u, j.dirMode)} from calculated position.` : '', heldText(x.held) ? `${heldText(x.held)}.` : '', x.notes || ''].filter(Boolean).join(' ');
        try { await navigator.clipboard.writeText(text); ctx.toast('Description copied'); } catch { ctx.toast(text); }
        break;
      }
      case 'csv': {
        const name = `${j.quick ? 'monuments' : `${j.name.replace(/[^\w-]+/g, '_')}_monuments`}.csv`;
        ctx.offerFile(name, monumentsToCSV({ job: j, findPoint: ctx.findPoint, units: u, dirMode: j.dirMode, decimals: j.coordDecimals ?? 3 }), 'text/csv');
        break;
      }
      case 'pdf': ctx.openPdf(); break;
      case 'del': {
        if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Tap again to delete'; break; }
        j.monuments = j.monuments.filter((m) => m.id !== x.id); ui.monId = null; ctx.save(true); again(); ctx.toast('Monument deleted'); break;
      }
    }
  });

  // Pick the shot by itself when one monument shot is clearly closest to the photo.
  if (m && !has(m.pt) && !m.ptAuto) {
    const g = monGeo(j, m), ref = g && geoRefFor(j, ctx.findPoint, { skip: m.id });
    if (ref) {
      const c = nearestShots(ctx.allPoints(j), ref.toGrid(g.lat, g.lon), { limit: 20, within: near }).filter((s) => s.mon);
      if (c.length && c[0].dist <= autoWithin && (c.length === 1 || c[1].dist > c[0].dist * 2)) {
        m.pt = String(c[0].p.name); m.ptAuto = m.pt;
        monPhotos(j, m).forEach((ph) => { if (!has(ph.tag) || ph.tag === m.name) ph.tag = m.pt; });
        ctx.save(true); again();
      }
    }
  }
}

