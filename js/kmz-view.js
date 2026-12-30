// Save as KMZ dialog, opened from the Points screen and from a file in File Explorer.
// Kept apart from app.js (like the other -view files); js/kmz.js does the work.
import { dismissLayer } from './motion.js';
import { kmzRef, placePoints, mappable, looksLocal, anchorPoint, makeKMZ } from './kmz.js';
import { ZONES, GRID_UNITS } from './spcs.js';
import { formatLatLon, mapsUrl, parseLatLon, getFix, accuracyText } from './geo.js';
import { fixed } from './num.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * ctx = { job, points, name (for the file and the folder in Earth), file (imported file id or ''),
 *         save(), toast(msg), offerBytes(name, bytes, mime) }
 */
export function openKmzDialog(ctx) {
  const { job: j, points } = ctx;
  const usable = mappable(points), skipped = points.length - usable.length;
  if (!usable.length) { ctx.toast('No points with a northing and easting to export'); return; }
  const u = j.units === 'm' ? 'm' : 'ft', cd = j.coordDecimals ?? 3;
  const local = looksLocal(points);
  const count = `${usable.length} point${usable.length === 1 ? '' : 's'}`;

  const wrap = document.createElement('div');
  wrap.className = 'modal-back';
  document.body.appendChild(wrap);
  const $ = (sel) => wrap.querySelector(sel);
  const anchor = (i) => j.kmz?.anchors?.[i] || {};

  function draw() {
    const r = j.geoRef || {}, spc = r.mode === 'spc';
    const chosen = spc || r.mode === 'fit' || !!kmzRef(j);
    wrap.innerHTML = `<div class="panel stack" role="dialog" aria-modal="true" aria-labelledby="kmz-h" style="width:min(520px,100%);max-height:92vh;overflow:auto">
      <div class="row between"><h3 id="kmz-h">Save as KMZ</h3><button class="ghost icon-btn" data-x aria-label="Close">✕</button></div>
      <p class="small muted" style="margin:0">${count} for Google Earth, each with its number, description and coordinates.${skipped ? ` ${skipped} without a northing and easting will be left out.` : ''}</p>
      <label>Your points are on<select id="kmz-zone">
        ${chosen ? '' : '<option value="none" selected>Choose…</option>'}
        <option value="" ${chosen && !spc ? 'selected' : ''}>Local or assumed coordinates</option>
        <optgroup label="State plane (NAD83)">${ZONES.map((z) => `<option value="${z.code}" ${spc && +r.zone === z.code ? 'selected' : ''}>${esc(z.name)}</option>`).join('')}</optgroup>
      </select></label>
      ${spc ? `<label>Grid units<select id="kmz-units">${Object.entries(GRID_UNITS).map(([k, l]) => `<option value="${k}" ${(r.units || (u === 'm' ? 'm' : 'usft')) === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>` : ''}
      ${chosen && !spc ? `<p class="small" style="margin:0">Give the latitude and longitude of one point, or two far apart so the job is turned the right way too. You can copy them from Google Maps by pressing and holding on the spot.</p>
        ${[0, 1].map((i) => `<div class="stack" style="gap:4px"><div style="display:grid;grid-template-columns:minmax(70px,1fr) 3fr;gap:8px">
          <label>Point #<input id="kmz-pt${i}" data-a="${i}" data-f="pt" value="${esc(anchor(i).pt)}" autocomplete="off"></label>
          <label>Lat, long<input id="kmz-ll${i}" data-a="${i}" data-f="ll" value="${esc(anchor(i).ll)}" autocomplete="off"></label></div>
          <div class="row between"><span class="small muted" id="kmz-at${i}"></span><button class="ghost" data-here="${i}">I'm standing on it</button></div></div>`).join('')}` : ''}
      <div id="kmz-status" class="stack" style="gap:6px" role="status"></div>
      <div class="row"><button class="primary" data-go>Save KMZ</button><button data-x>Cancel</button></div>
    </div>`;
    check();
  }

  /** Where the points land right now, any cautions, and whether Save can be pressed. */
  function check() {
    const spc = j.geoRef?.mode === 'spc';
    for (const i of [0, 1]) {
      const el = $(`#kmz-at${i}`);
      if (!el) continue;
      const a = anchor(i), p = anchorPoint(j, a);
      $(`#kmz-ll${i}`).setAttribute('aria-invalid', !!a.ll && !parseLatLon(a.ll));
      el.textContent = !a.pt ? '' : !p ? `Point ${a.pt} not found` : mappable([p]).length ? `N ${fixed(Number(p.n), cd)}, E ${fixed(Number(p.e), cd)}${p.desc ? ` · ${p.desc}` : ''}` : `Point ${a.pt} has no coordinates`;
    }
    const ref = kmzRef(j), placed = ref ? placePoints(points, ref) : [];
    const warn = [];
    if (spc && local) warn.push('These coordinates look too small for state plane. If the job is on assumed coordinates, choose Local above.');
    if (!spc && !local) warn.push('These coordinates look like state plane. Pick the zone above for the best result.');
    if (ref?.fit) {
      if (ref.kind === 'gps') warn.push('Placed from phone GPS, so expect the pins to be off by 10 to 50 ft. Known positions typed above are used instead when you add them.');
      if (ref.fit.n === 1) warn.push('With one point, the job is assumed to face true north. Add a second to turn it.');
      else if (!ref.fit.rotated) warn.push('The known points are too close together to turn the job, so it is assumed to face true north.');
      if (ref.fit.rms > (u === 'm' ? 5 : 15)) warn.push(`The known points disagree by about ${fixed(ref.fit.rms, 0)} ${u}. Check their numbers and positions.`);
    }
    const first = placed[0];
    $('#kmz-status').innerHTML = (first
      ? `<p class="small" style="margin:0"><b>Point ${esc(first.name)}</b> lands at ${esc(formatLatLon(first))}. <a href="${esc(mapsUrl(first))}" target="_blank" rel="noopener">Check it on the map</a></p>`
      : `<p class="small muted" style="margin:0">${ref ? 'These coordinates do not land anywhere in that zone.' : !$('#kmz-pt0') ? 'Google Earth needs latitude and longitude, so pick the coordinate system your points are on.' : 'Fill in at least one known point.'}</p>`)
      + warn.map((w) => `<p class="small warn-text" style="margin:0">${esc(w)}</p>`).join('');
    $('[data-go]').disabled = !first;
    return { ref, placed };
  }

  function setAnchor(i, change) {
    const list = [0, 1].map((k) => ({ pt: '', ll: '', ...anchor(k) }));
    Object.assign(list[i], change);
    // Remember which list the number was typed for: two files can both have a point 1.
    if ('pt' in change) list[i].file = ctx.file || '';
    j.kmz = { ...j.kmz, anchors: list };
    ctx.save();
  }

  wrap.addEventListener('change', (e) => {
    if (e.target.id === 'kmz-zone') {
      const v = e.target.value;
      if (v === 'none') return;
      j.geoRef = v ? { mode: 'spc', zone: +v, units: j.geoRef?.units || (u === 'm' ? 'm' : 'usft') } : { mode: 'fit' };
      ctx.save(); draw(); $('#kmz-zone').focus();
    }
    if (e.target.id === 'kmz-units') { j.geoRef.units = e.target.value; ctx.save(); check(); }
  });
  wrap.addEventListener('input', (e) => {
    const { a, f } = e.target.dataset;
    if (a == null) return;
    setAnchor(+a, { [f]: e.target.value.trim() });
    check();
  });
  wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') dismissLayer(wrap); });
  wrap.addEventListener('click', async (e) => {
    if (e.target === wrap || e.target.closest('[data-x]')) { dismissLayer(wrap); return; }
    const here = e.target.closest('[data-here]');
    if (here) {
      const i = +here.dataset.here;
      here.disabled = true; here.textContent = 'Getting location…';
      try {
        const g = await getFix();
        setAnchor(i, { ll: formatLatLon(g, 7) });
        ctx.toast(`Location set, ${accuracyText(g, u) || 'accuracy unknown'}`);
        if (wrap.isConnected) draw();
      } catch (err) { ctx.toast(err.message); here.disabled = false; here.textContent = "I'm standing on it"; }
      return;
    }
    if (!e.target.closest('[data-go]')) return;
    const { ref, placed } = check();
    if (!placed.length) return;
    const bytes = makeKMZ(placed, { name: ctx.name, note: `${ref.label}. Made with Survey Sam.`, units: ref.units, decimals: cd });
    ctx.offerBytes(`${ctx.name.replace(/[^\w-]+/g, '_')}.kmz`, bytes, 'application/vnd.google-earth.kmz');
    dismissLayer(wrap);
  });
  draw();
  $('#kmz-zone').focus();
}
