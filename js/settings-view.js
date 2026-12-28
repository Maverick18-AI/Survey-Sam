// Settings screen: the optional AI helper. Everything here stays on this device (see ai.js).
import { AI_PROVIDERS, loadAi, saveAi, aiKey, checkAi, AiError } from './ai.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function renderSettings($main, { toast }) {
  const cfg = loadAi(), p = AI_PROVIDERS[cfg.provider];
  const store = () => { if (!saveAi(cfg)) toast('This browser is not letting the app save settings'); };
  $main.innerHTML = `<div class="stack" id="settings-view" style="max-width:640px">
    <h1>Settings</h1>
    <div class="panel stack">
      <h3>AI helper</h3>
      <p class="small muted" style="margin:0">Type what you want in plain words on the Line offsets screen and the AI fills in the boxes for you to check. The app still does all the math. Everything else works the same with this off.</p>
      <label style="flex-direction:row;align-items:center;gap:10px;color:var(--ink)"><input type="checkbox" id="ai-on" ${cfg.on ? 'checked' : ''} style="width:22px;height:22px;flex:none;margin:0"><span>Turn on the AI helper</span></label>
      ${cfg.on ? `
      <div class="stack" style="gap:4px"><span class="small">Whose AI</span><div class="seg" role="group">${Object.entries(AI_PROVIDERS).map(([k, v]) => `<button type="button" data-ai-provider="${k}" aria-pressed="${k === cfg.provider}">${v.label}</button>`).join('')}</div></div>
      <label>Your ${p.label} API key<input id="ai-key" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(cfg.keys[cfg.provider] || '')}"></label>
      <p class="hint" style="margin:0"><a href="${p.keys}" target="_blank" rel="noopener noreferrer">Get a key from ${p.company}</a>. A Claude or ChatGPT subscription doesn't include one: the API is a separate account, and ${p.company} bills you for what you use.</p>
      <label>Model <span class="hint">blank = ${p.model}</span><input id="ai-model" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(cfg.models[cfg.provider] || '')}"></label>
      <div class="row"><button class="primary" data-ai="check">Check key</button><button data-ai="remove">Remove key</button></div>
      <p class="small" style="margin:0" id="ai-status" role="status"></p>
      <p class="hint" style="margin:0">The key is saved in this browser only. It's never put in a job, a backup or Google Drive. Anyone who can use this browser could use it, so set a spending limit on the key and remove it from shared devices. When you ask for something, your typed request and the job's units go to ${p.company}. Your points, jobs and photos don't.</p>` : ''}
    </div>
  </div>`;
  const root = $main.querySelector('#settings-view');
  const status = (t, bad = false) => { const el = root.querySelector('#ai-status'); if (el) { el.textContent = t; el.style.color = bad ? 'var(--bad)' : 'var(--good)'; } };
  const redraw = () => { store(); renderSettings($main, { toast }); };
  root.addEventListener('input', (e) => {
    if (e.target.id === 'ai-key') cfg.keys[cfg.provider] = e.target.value.trim();
    else if (e.target.id === 'ai-model') cfg.models[cfg.provider] = e.target.value.trim();
    else return;
    status(''); store();
  });
  root.addEventListener('change', (e) => { if (e.target.id === 'ai-on') { cfg.on = e.target.checked; redraw(); } });
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-ai-provider], [data-ai]');
    if (!b) return;
    if (b.dataset.aiProvider) { cfg.provider = b.dataset.aiProvider; redraw(); return; }
    if (b.dataset.ai === 'remove') { delete cfg.keys[cfg.provider]; redraw(); toast(`${p.label} key removed from this device`); return; }
    if (!aiKey(cfg)) { status('Enter your API key first.', true); return; }
    b.disabled = true; status('Checking…');
    try { await checkAi(cfg); status('The key works.'); } catch (err) {
      if (!(err instanceof AiError)) throw err;
      status(err.message, true);
    } finally { b.disabled = false; }
  });
}
