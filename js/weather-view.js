// Temperature and pressure screen (Reference): looks up the conditions where you
// stand so you can key them into the total station, and works them out by hand
// from a thermometer, a barometer or a weather app's sea-level pressure.
import { getFix } from './geo.js';
import {
  fetchWeather, readout, ppm, toHpa, fromHpa, cToF, fToC, stationFromSeaLevel, ftToM, mToFt,
} from './weather.js';
import { fixed, signed } from './num.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const numOf = (v) => (v === '' || v == null ? NaN : Number(String(v).replace(/,/g, '')));

export const weatherIcon = `<svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><path d="M9 4a3 3 0 0 1 3 3v9.3a5 5 0 1 1-6 0V7a3 3 0 0 1 3-3z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="9" cy="20.5" r="2.2" fill="currentColor"/><path d="M9 11v8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="20.5" cy="10" r="5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M20.5 10l2.6-2.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M17 20h7M17 24h5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`;

const CSS = `
#wx-view .wx-hero { display: grid; gap: 12px; grid-template-columns: repeat(3, minmax(0, 1fr)); }
#wx-view .wx-big { padding: 12px; min-width: 0; border: 1px solid var(--line); border-radius: 10px; background: var(--surface); display: grid; gap: 2px; }
#wx-view .wx-big .v { font-family: var(--f-data); font-size: clamp(1.45rem, 6vw, 2.2rem); font-weight: 600; line-height: 1.1; display: flex; flex-wrap: wrap; align-items: baseline; column-gap: 3px; }
#wx-view .wx-big .v small { font-size: .5em; font-weight: 500; }
#wx-view .wx-big .alt { font-family: var(--f-data); color: var(--muted); font-size: .85rem; }
#wx-view .wx-big .eyebrow { font-size: .78rem; }
#wx-view .wx-units { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 4px 16px; margin: 0; }
#wx-view .wx-units dt { color: var(--muted); }
#wx-view .wx-units dd { margin: 0; font-family: var(--f-data); font-weight: 500; }
#wx-view .wx-in { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); align-items: end; }
#wx-view .wx-pair { display: flex; gap: 6px; align-items: center; }
#wx-view .wx-pair input { min-width: 0; flex: 1; }
#wx-view .wx-pair select { width: auto; flex: none; }
#wx-view .wx-err { color: var(--danger, #b3261e); margin: 0; }
`;

function ensureCss() {
  if (document.getElementById('wx-css')) return;
  const s = document.createElement('style');
  s.id = 'wx-css'; s.textContent = CSS;
  document.head.appendChild(s);
}

function ago(iso) {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (!Number.isFinite(min)) return '';
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 48 ? `${h} hour${h === 1 ? '' : 's'} ago` : new Date(iso).toLocaleDateString();
}

/** The big readout and every unit for one temperature and station pressure. */
function results(tempC, hpa, rh, { units }) {
  const r = readout(tempC, hpa);
  const p = ppm(tempC, hpa, rh);
  const imperial = units !== 'm';
  return `<div class="wx-hero">
      <div class="wx-big"><span class="eyebrow">Temp</span>
        <span class="v">${imperial ? `${r.f}<small>°F</small>` : `${r.c}<small>°C</small>`}</span><span class="alt">${imperial ? `${r.c} °C` : `${r.f} °F`}</span></div>
      <div class="wx-big"><span class="eyebrow">Pressure</span>
        <span class="v">${imperial ? `${r.inHg}<small>inHg</small>` : `${r.hPa}<small>hPa</small>`}</span><span class="alt">${imperial ? `${r.hPa} hPa` : `${r.inHg} inHg`}</span></div>
      <div class="wx-big"><span class="eyebrow">PPM</span>
        <span class="v">${Number.isFinite(p) ? signed(p, 0) : '—'}</span><span class="alt">${rh != null ? `${fixed(rh, 0)} % RH` : '60 % RH'}</span></div>
    </div>
    <dl class="wx-units">
      <dt>Temperature</dt><dd>${r.f} °F · ${r.c} °C</dd>
      <dt>Pressure</dt><dd>${r.inHg} inHg · ${r.mmHg} mmHg · ${r.hPa} hPa (mbar)</dd>
      ${rh != null ? `<dt>Humidity</dt><dd>${fixed(rh, 0)} %</dd>` : ''}
    </dl>`;
}

// Lookup progress lives here, not in saved state, so a closed app never reopens stuck on "Finding you…".
let busy = '', lookErr = '';

export function renderWeather($main, { units = 'ft', state, save = () => {}, toast = () => {} }) {
  ensureCss();
  const st = state;
  const imperial = units !== 'm';
  const f = st.form || (st.form = {});
  f.tu = f.tu || (imperial ? 'F' : 'C');
  f.pu = f.pu || (imperial ? 'inHg' : 'hPa');
  f.kind = f.kind || 'station';
  const L = st.last;
  const old = L && Date.now() - new Date(L.time).getTime() > 60 * 60000;

  $main.innerHTML = `<div class="stack" id="wx-view">
    <div><div class="eyebrow">Reference</div><h1>Temperature and pressure</h1>
      <p class="small muted" style="margin:4px 0 0">For the total station's atmospheric (PPM) correction. Enter the temperature and the <b>station pressure</b>, the actual pressure where you stand, not the sea-level figure weather apps show.</p></div>

    <div class="panel stack">
      <div class="row between" style="flex-wrap:wrap;gap:8px">
        <h2 style="margin:0">Here, now</h2>
        <button class="primary" data-wx="look" ${busy ? 'disabled' : ''}>${busy ? esc(busy) : L ? 'Refresh' : 'Get conditions here'}</button>
      </div>
      ${lookErr ? `<p class="small wx-err" role="alert">${esc(lookErr)}</p>` : ''}
      ${L ? `${results(L.tempC, L.stationHpa, L.rh, { units })}
        <p class="small muted" style="margin:0">Weather model for ${fixed(L.lat, 3)}, ${fixed(L.lon, 3)}, ground elevation ${L.elevM != null ? (imperial ? `${fixed(mToFt(L.elevM), 0)} ft` : `${fixed(L.elevM, 0)} m`) : 'unknown'}${L.mslHpa != null ? ` · sea-level pressure ${imperial ? `${fixed(fromHpa(L.mslHpa, 'inHg'), 2)} inHg` : `${fixed(L.mslHpa, 1)} hPa`}` : ''} · updated ${esc(ago(L.time))}${old ? ' <span class="tag">Refresh before you set up</span>' : ''}.</p>`
        : '<p class="small muted" style="margin:0">Uses your phone\'s location and the free Open-Meteo weather service. It needs a signal; you can type values in below without one.</p>'}
      <p class="small muted" style="margin:0">A thermometer and barometer at the instrument beat a weather model. In the sun, shade the thermometer. Pressure drops about 0.1 inHg per 90 ft (1 hPa per 8 m) of height, so adjust below for a tall setup.</p>
    </div>

    <div class="panel stack">
      <div class="row between" style="flex-wrap:wrap;gap:8px"><h2 style="margin:0">Work it out</h2>
        ${L ? '<button class="ghost" data-wx="fill">Fill from lookup</button>' : ''}</div>
      <div class="wx-in">
        <label>Temperature<span class="wx-pair"><input inputmode="decimal" data-wf="t" value="${esc(f.t ?? '')}" placeholder="${f.tu === 'F' ? 'e.g. 68' : 'e.g. 20'}">
          <select data-wf="tu" aria-label="Temperature unit"><option value="F" ${f.tu === 'F' ? 'selected' : ''}>°F</option><option value="C" ${f.tu === 'C' ? 'selected' : ''}>°C</option></select></span></label>
        <label>Pressure<span class="wx-pair"><input inputmode="decimal" data-wf="p" value="${esc(f.p ?? '')}" placeholder="${f.pu === 'inHg' ? 'e.g. 29.92' : f.pu === 'mmHg' ? 'e.g. 760' : 'e.g. 1013'}">
          <select data-wf="pu" aria-label="Pressure unit">${['inHg', 'hPa', 'mmHg'].map((u) => `<option value="${u}" ${f.pu === u ? 'selected' : ''}>${u === 'hPa' ? 'hPa / mbar' : u}</option>`).join('')}</select></span></label>
        <label>Pressure is<select data-wf="kind"><option value="station" ${f.kind === 'station' ? 'selected' : ''}>On site (barometer)</option><option value="sea" ${f.kind === 'sea' ? 'selected' : ''}>Sea level (weather app)</option></select></label>
        ${f.kind === 'sea' ? `<label>Elevation here (${imperial ? 'ft' : 'm'})<input inputmode="decimal" data-wf="elev" value="${esc(f.elev ?? '')}" placeholder="${imperial ? 'e.g. 850' : 'e.g. 260'}"></label>` : ''}
        <label>Humidity (%)<input inputmode="decimal" data-wf="rh" value="${esc(f.rh ?? '')}" placeholder="60"></label>
      </div>
      <div id="wx-out"></div>
    </div>

    <p class="small muted" style="margin:0">PPM uses Leica's formula (0 ppm at 12 °C, 1013.25 hPa, 60 % humidity). Most instruments work out PPM themselves once you enter temperature and pressure, and other makes can differ by a ppm or two. 10 °F or 0.3 inHg off is about 10 ppm, or 0.01 ft per 1,000 ft.</p>
  </div>`;

  const root = $main.querySelector('#wx-view');
  const out = root.querySelector('#wx-out');
  const again = () => renderWeather($main, { units, state: st, save, toast });

  function calc() {
    const t = numOf(f.t), p = numOf(f.p), rh = numOf(f.rh), elev = numOf(f.elev);
    if (!Number.isFinite(t) || !Number.isFinite(p)) { out.innerHTML = '<p class="small muted" style="margin:0">Enter a temperature and pressure.</p>'; return; }
    const tempC = f.tu === 'F' ? fToC(t) : t;
    let hpa = toHpa(p, f.pu);
    if (f.kind === 'sea') {
      if (!Number.isFinite(elev)) { out.innerHTML = '<p class="small muted" style="margin:0">Enter the elevation here to turn sea-level pressure into station pressure.</p>'; return; }
      hpa = stationFromSeaLevel(hpa, imperial ? ftToM(elev) : elev, tempC);
    }
    if (hpa < 500 || hpa > 1100 || tempC < -60 || tempC > 60) { out.innerHTML = '<p class="small wx-err" style="margin:0">Check the units: that temperature or pressure is out of range.</p>'; return; }
    out.innerHTML = `${f.kind === 'sea' ? '<p class="small muted" style="margin:0 0 8px">Station pressure at your elevation:</p>' : ''}${results(tempC, hpa, Number.isFinite(rh) ? rh : null, { units })}`;
  }
  calc();

  root.addEventListener('input', (e) => {
    const k = e.target.dataset.wf;
    if (!k || e.target.tagName === 'SELECT') return; // selects are handled on change
    f[k] = e.target.value;
    save(); calc();
  });
  root.addEventListener('change', (e) => {
    const k = e.target.dataset.wf, to = e.target.value;
    if (!k || e.target.tagName !== 'SELECT') return;
    // Convert what's typed so switching units keeps the same reading (f still holds the old unit here).
    if (k === 'tu' && to !== f.tu) { const v = numOf(f.t); if (Number.isFinite(v)) f.t = fixed(to === 'F' ? cToF(v) : fToC(v), 1); }
    if (k === 'pu' && to !== f.pu) { const v = numOf(f.p); if (Number.isFinite(v)) f.p = fixed(fromHpa(toHpa(v, f.pu), to), to === 'inHg' ? 2 : 1); }
    f[k] = to;
    save(); again();
  });

  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-wx]');
    if (!b) return;
    if (b.dataset.wx === 'fill' && L) {
      Object.assign(f, {
        t: fixed(f.tu === 'F' ? cToF(L.tempC) : L.tempC, 1),
        rh: L.rh != null ? fixed(L.rh, 0) : '',
      });
      if (f.kind === 'sea' && L.mslHpa != null) f.p = fixed(fromHpa(L.mslHpa, f.pu), f.pu === 'inHg' ? 2 : 1);
      else { f.kind = 'station'; f.p = fixed(fromHpa(L.stationHpa, f.pu), f.pu === 'inHg' ? 2 : 1); }
      if (L.elevM != null) f.elev = fixed(imperial ? mToFt(L.elevM) : L.elevM, 0);
      save(); again();
      return;
    }
    if (b.dataset.wx === 'look') {
      // The lookup can take a while; if they've moved to another screen, don't draw this one over it.
      const redraw = () => { if (document.getElementById('wx-view')) again(); };
      lookErr = ''; busy = 'Finding you…'; again();
      try {
        const g = await getFix({ timeout: 20000, maxAge: 5 * 60000 });
        busy = 'Getting the weather…'; redraw();
        const w = await fetchWeather(g);
        st.last = { ...w, lat: g.lat, lon: g.lon };
        toast('Conditions updated');
      } catch (err) {
        lookErr = err?.message || String(err);
      }
      busy = '';
      save(); redraw();
    }
  });
}
