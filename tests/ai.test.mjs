import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AI_PROVIDERS, loadAi, saveAi, aiReady, askAi, checkAi, AiError } from '../js/ai.js';
import { OFFSET_SCHEMA, offsetPrompt, offsetProposal } from '../js/offset-ai.js';
import { computeLineOffsets } from '../js/offset.js';

const box = () => { const m = new Map(); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
const cfg = (provider) => ({ on: true, provider, keys: { claude: 'sk-c', openai: 'sk-o' }, models: {} });
const reply = (status, json) => async (url, opt) => { reply.last = { url, opt, body: opt.body && JSON.parse(opt.body) }; return { ok: status < 400, status, json: async () => json }; };
const q = { system: 's', text: 't', schema: OFFSET_SCHEMA, name: 'x' };

test('the helper is off by default and needs both the switch and a key', () => {
  const s = box();
  assert.equal(loadAi(s).on, false);
  assert.equal(aiReady({ ...loadAi(s), on: true }), false);
  saveAi(cfg('openai'), s);
  assert.equal(aiReady(loadAi(s)), true);
  assert.equal(aiReady({ ...loadAi(s), on: false }), false);
  s.setItem('surveybuddy.ai', '{"provider":"constructor"}');
  assert.equal(loadAi(s).provider, 'claude');
});

test("the key is stored apart from the app's data, which is what backups are made from", () => {
  const s = box();
  saveAi(cfg('claude'), s);
  assert.deepEqual([...s.m.keys()], ['surveybuddy.ai']);
  for (const f of ['store.js', 'bundle.js', 'backup-view.js', 'gdrive.js', 'app.js']) assert.doesNotMatch(readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8'), /surveybuddy\.ai|\.\/ai\.js/, f);
});

test('the content security policy allows both providers', () => {
  const connect = /connect-src ([^;]+)/.exec(readFileSync(new URL('../index.html', import.meta.url), 'utf8'))[1].split(' ');
  for (const p of Object.values(AI_PROVIDERS)) assert.ok(connect.includes(new URL(p.api).origin), p.api);
});

test('each provider gets its own key and request shape, and its answer is read', async () => {
  assert.deepEqual(await askAi(cfg('claude'), q, reply(200, { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: '{"a":1}' }] })), { a: 1 });
  assert.equal(reply.last.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(reply.last.opt.headers['x-api-key'], 'sk-c');
  assert.equal(reply.last.body.output_config.format.schema.additionalProperties, false);
  assert.ok(!JSON.stringify(reply.last).includes('sk-o'));
  assert.deepEqual(await askAi(cfg('openai'), q, reply(200, { status: 'completed', output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: '{"a":2}' }] }] })), { a: 2 });
  assert.equal(reply.last.url, 'https://api.openai.com/v1/responses');
  assert.equal(reply.last.opt.headers.authorization, 'Bearer sk-o');
  assert.ok(reply.last.body.text.format.strict && reply.last.body.store === false);
  assert.ok(!JSON.stringify(reply.last).includes('sk-c'));
});

test('problems come back in plain words', async () => {
  const fails = (c, f, re) => assert.rejects(askAi(c, q, f), (e) => e instanceof AiError && re.test(e.message));
  await fails(cfg('claude'), reply(401, { error: { message: 'bad sk-c' } }), /did not accept the API key/);
  await fails(cfg('openai'), reply(429, { error: { message: 'You exceeded your current quota' } }), /out of credit/);
  await fails(cfg('claude'), reply(529, null), /having trouble/);
  await fails(cfg('claude'), async () => { throw new TypeError('x'); }, /Check your signal/);
  await fails(cfg('claude'), reply(200, { stop_reason: 'refusal', content: [] }), /declined/);
  await fails(cfg('claude'), reply(200, { stop_reason: 'schema_enforcement_failed', content: [{ type: 'text', text: '{"a"' }] }), /did not finish/);
  await fails(cfg('openai'), reply(200, { status: 'incomplete', output: [] }), /did not finish/);
  await fails(cfg('openai'), reply(200, { status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'no' }] }] }), /declined/);
  await fails({ ...cfg('claude'), keys: { claude: 'sk c' } }, reply(200, {}), /Copy it again/);
  await assert.rejects(checkAi(cfg('claude'), reply(404, {})), /no model called "claude-opus-5-6"/);
  assert.equal(reply.last.opt.method, 'GET');
});

test('a request the browser hides the answer to still reports a bad key', async () => {
  const hidden = async (url, opt) => { if (opt.method === 'POST') throw new TypeError('Failed to fetch'); return reply(401, {})(url, opt); };
  await assert.rejects(askAi(cfg('openai'), q, hidden), /did not accept the API key/);
});

// Both providers need every object closed and every key required
test('the schema is strict all the way down', () => {
  const walk = (s) => {
    if (s.type === 'object') { assert.equal(s.additionalProperties, false); assert.deepEqual(s.required, Object.keys(s.properties)); Object.values(s.properties).forEach(walk); }
    if (s.items) walk(s.items);
  };
  walk(OFFSET_SCHEMA);
  assert.match(offsetPrompt('m'), /in meters/);
});

const none = { point: null, northing: null, easting: null, elevation: null };
const off = (o) => ({ distance: '10', side: 'right', elevation_mode: 'own', elevation: null, elevation_at_end: null, above_or_below_line: null, ...o });
const answer = (o) => ({ line_start: { ...none, point: '1' }, line_end: { ...none, point: '2' }, offsets: [off()], add_to_current: false, interval: null, past_each_end: null, other_distances: [], first_point_number: null, description: null, not_covered: null, ...o });
const pts = { 1: { n: 1000, e: 5000, z: 100 }, 2: { n: 1100, e: 5000, z: 102 } }; // due north, 2%
const blank = () => ({ a: {}, b: {}, offsets: [{ dist: '', side: 'R', elev: 'own' }], interval: '25' });
const propose = (o, st = blank()) => offsetProposal(answer(o), st, { units: 'ft', find: (n) => pts[n] });

test('an answer fills the boxes from saved points and the app does the math', () => {
  const st = blank(), before = structuredClone(st);
  const { next, notes } = propose({ offsets: [off({ elevation: '98.50' }), off({ distance: `2'6"`, side: 'left', elevation_mode: 'follow_line', above_or_below_line: `-0'6"` })], past_each_end: '10' }, st);
  assert.deepEqual(st, before, 'nothing changes until the person accepts');
  assert.deepEqual(notes, []);
  assert.equal(next.interval, '', 'a new request does not inherit an old interval');
  const r = computeLineOffsets(next);
  assert.deepEqual(r.points.map((p) => p.z), [98.5, 98.5, 98.5, 98.5, 99.5, 99.5, 101.5, 101.5]);
  assert.equal(r.points[5].e, 4997.5);
});

test('no elevation asked for stays blank, never the slope of the line', () => {
  assert.ok(computeLineOffsets(propose({}).next).points.every((p) => p.z === null));
});

test('a missing side is left for the person, not guessed', () => {
  const { next, notes } = propose({ offsets: [off({ side: null })] });
  assert.equal(next.offsets[0].side, '');
  assert.equal(notes.length, 1);
  assert.equal(computeLineOffsets(next).points.length, 0);
});

test('compass sides are worked out from the line', () => {
  const side = (s) => propose({ offsets: [off({ side: s })] }).next.offsets[0].side;
  assert.deepEqual(['east', 'west', 'north'].map(side), ['R', 'L', '']);
});

test('unknown points, leftovers and bad values are pointed out', () => {
  assert.match(propose({ line_end: { ...none, point: '9' } }).notes[0], /no point 9/);
  assert.equal(propose({ not_covered: 'Curves are not covered.' }).notes[0], 'Curves are not covered.');
  assert.match(propose({ interval: 'ten' }).notes[0], /interval/);
  assert.ok(offsetProposal({}, blank(), { units: 'ft', find: () => null }).notes.length); // an empty answer doesn't throw
});

test('"also" keeps what is there, and an unmentioned line is kept', () => {
  const st = { a: { n: '0', e: '0' }, b: { n: '50', e: '0' }, offsets: [{ dist: '5', side: 'L', elev: 'own' }], interval: '25' };
  const { next } = propose({ line_start: none, line_end: none, add_to_current: true }, st);
  assert.deepEqual(next.offsets.map((o) => o.dist), ['5', '10']);
  assert.equal(next.interval, '25');
  assert.equal(next.b.n, '50');
});
