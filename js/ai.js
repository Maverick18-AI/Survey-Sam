// Optional AI helper: off until the person turns it on in Settings and enters
// their own API key. It only turns a typed request into calculator inputs; the
// app's own math does every calculation.
//
// The key is kept under its own localStorage key, apart from the app's data, so
// it can't end up in a job, a backup file or Google Drive. There is no server:
// requests go from this device straight to the provider.
//
// Plain fetch, not the providers' SDKs: the app has no build step and its
// content security policy doesn't load scripts from a CDN.

const KEY = 'surveybuddy.ai';
const TIMEOUT_MS = 90000;

export class AiError extends Error {}
class UnreachableError extends AiError {}

const claudeHeaders = (key) => ({ 'x-api-key': key, 'anthropic-version': '2026-10-21', 'anthropic-dangerous-direct-browser-access': 'true' });
const openaiHeaders = (key) => ({ authorization: `Bearer ${key}` });

export const AI_PROVIDERS = {
  claude: {
    label: 'Claude', company: 'Anthropic', model: 'claude-opus-5-6', keys: 'https://platform.claude.com/settings/keys',
    api: 'https://api.anthropic.com/v1', path: '/messages', headers: claudeHeaders,
    body: ({ model, system, text, schema }) => ({
      model, max_tokens: 16000, system, messages: [{ role: 'user', content: text }],
      output_config: { effort: 'low', format: { type: 'json_schema', schema } },
    }),
    read: (r) => {
      if (r.stop_reason === 'refusal') throw new AiError('Claude declined that request. Try wording it another way.');
      if (r.stop_reason !== 'end_turn') throw new AiError('Claude did not finish its answer. Try again.');
      return (r.content || []).filter((b) => b.type === 'text').pop()?.text;
    },
  },
  openai: {
    label: 'OpenAI', company: 'OpenAI', model: 'gpt-6.3-astra', keys: 'https://platform.openai.com/api-keys',
    api: 'https://api.openai.com/v1', path: '/responses', headers: openaiHeaders,
    body: ({ model, system, text, schema, name }) => ({
      model, store: false, max_output_tokens: 16000,
      input: [{ role: 'system', content: system }, { role: 'user', content: text }],
      text: { format: { type: 'json_schema', name, strict: true, schema } },
    }),
    read: (r) => {
      const parts = (r.output || []).filter((x) => x.type === 'message').flatMap((x) => x.content || []);
      if (parts.some((p) => p.type === 'refusal')) throw new AiError('OpenAI declined that request. Try wording it another way.');
      if (r.status !== 'completed') throw new AiError('OpenAI did not finish its answer. Try again.');
      return parts.filter((p) => p.type === 'output_text').map((p) => p.text).join('');
    },
  },
};

const browserStorage = () => { try { return globalThis.localStorage; } catch { return null; } };

/** { on, provider, keys: { claude, openai }, models: { claude, openai } }, all kept on this device only. */
export function loadAi(storage = browserStorage()) {
  let c = {};
  try { c = JSON.parse(storage?.getItem(KEY) || '{}') || {}; } catch { /* blocked storage or bad data */ }
  return { on: c.on === true, provider: Object.hasOwn(AI_PROVIDERS, c.provider) ? c.provider : 'claude', keys: { ...c.keys }, models: { ...c.models } };
}

/** Returns false when the browser won't store it. */
export function saveAi(cfg, storage = browserStorage()) {
  try { storage.setItem(KEY, JSON.stringify(cfg)); return true; } catch { return false; }
}

export const aiKey = (cfg) => String(cfg.keys[cfg.provider] || '').trim();
export const aiModel = (cfg) => String(cfg.models[cfg.provider] || '').trim() || AI_PROVIDERS[cfg.provider].model;
export const aiReady = (cfg) => cfg.on && aiKey(cfg) !== '';

function failure(status, p, model, detail) {
  if (status === 401) return `${p.label} did not accept the API key. Check it in Settings.`;
  if (status === 402 || /quota|credit|billing/i.test(detail)) return `Your ${p.label} API account is out of credit or over its limit. Check its billing page.`;
  if (status === 403) return `This API key isn't allowed to do that at ${p.label}.`;
  if (status === 404) return `${p.label} has no model called "${model}" for this key. Check the model in Settings.`;
  if (status === 429) return `${p.label} is getting too many requests from this key. Wait a minute and try again.`;
  if (status >= 500) return `${p.label} is having trouble right now. Try again in a minute.`;
  return `${p.label} could not take that request${detail ? `: ${detail}` : '.'}`;
}

async function call(cfg, path, body, fetchFn) {
  const p = AI_PROVIDERS[cfg.provider], key = aiKey(cfg);
  if (!key) throw new AiError('Enter your API key in Settings first.');
  // A header can't hold anything else, and fetch would fail with a confusing error
  if (!/^[\x21-\x7e]+$/.test(key)) throw new AiError('The API key has a space or a character that keys never have. Copy it again.');
  let res, json;
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
  try {
    res = await fetchFn(p.api + path, { method: body ? 'POST' : 'GET', signal: stop.signal, credentials: 'omit', referrerPolicy: 'no-referrer',
      headers: { ...p.headers(key), ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    json = await res.json().catch(() => null);
  } catch {
    if (stop.signal.aborted) throw new AiError(`${p.label} took too long to answer. Try again.`);
    throw new UnreachableError(`Could not reach ${p.label}. Check your signal and try again.`);
  } finally { clearTimeout(timer); }
  if (!res.ok) throw new AiError(failure(res.status, p, aiModel(cfg), String(json?.error?.message || '').slice(0, 300)));
  if (!json) throw new AiError(`${p.label} sent back something the app could not read. Try again.`);
  return json;
}

/** Look the model up with the key: proves both are good and costs nothing. */
export async function checkAi(cfg, fetchFn = fetch) {
  await call(cfg, `/models/${encodeURIComponent(aiModel(cfg))}`, null, fetchFn);
}

/** Send a request and return the answer as an object shaped like `schema`. */
export async function askAi(cfg, { system, text, schema, name }, fetchFn = fetch) {
  const p = AI_PROVIDERS[cfg.provider];
  let answer;
  try { answer = await call(cfg, p.path, p.body({ model: aiModel(cfg), system, text, schema, name }), fetchFn); } catch (e) {
    // OpenAI's error replies to a request leave out the header that lets a page read
    // them, so a bad key looks like no signal. The key check can be read: ask it why.
    if (e instanceof UnreachableError) await checkAi(cfg, fetchFn);
    throw e;
  }
  const out = p.read(answer);
  try {
    const v = JSON.parse(out);
    if (v && typeof v === 'object' && !Array.isArray(v)) return v;
  } catch { /* falls through */ }
  throw new AiError(`${p.label} sent back something the app could not read. Try again.`);
}
