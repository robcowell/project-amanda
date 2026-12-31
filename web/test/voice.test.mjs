import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { phonesFor, timePhones } from '../src/mouth/index.js'
import { VOCAB, toTokens, timesFrom } from '../src/voice/tokens.js'
import { splitPhrases, wordTimes, heardUpTo, tokensOf } from '../src/voice/phrases.js'
import { DeviceVoice, deviceInput } from '../src/voice/device.js'
import { DIM, features } from '../src/voice/align.js'
import { level, shape } from '../src/voice/shape.js'
import { fetchGz, unpack } from '../src/voice/unpack.js'
import { ClaudeVoice, BrowserVoice, SilentVoice, chooseVoice } from '../src/voice/estimated.js'
import { createVoice } from '../src/voice/index.js'
import { Player } from '../src/voice/player.js'

const assets = new URL('../assets/voice/', import.meta.url), tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))
const only = (provider, more = {}) => createVoice({ prefer: [provider.kind, 'silent'], greetings: false, providers: { [provider.kind]: provider, silent: new SilentVoice({ speedup: 40 }) }, player: new Player({ Ctx: null }), ...more })

test('every symbol belongs to a phone, and durations add up', () => {
  const phones = phonesFor("Hello there, it's lovely to meet you. Is it five o'clock?"), { ids, owner } = toTokens(phones)
  assert.equal(ids.length, owner.length); assert.equal(ids[0], 0); assert.ok(ids.every((i) => i >= 0 && i < 178))
  phones.forEach((p, i) => assert.ok(owner.includes(i), `${p.p} is silent to the model`))
  assert.ok(owner.every((o, k) => !k || o >= owner[k - 1]), 'owners only move forward')
  const t = timesFrom(phones, owner, ids.map(() => 2), 25); assert.equal(t.durationMs, ids.length * 50); assert.equal(t.phones.at(-1).t1 + t.tailMs, t.durationMs)
})
test('the symbol table is the one the model was trained with', () => { for (const [c, i] of [['$', 0], [' ', 16], ['a', 43], ['ə', 83], ['ˈ', 156], ['ː', 158], ['ɹ', 123]]) assert.equal(VOCAB.get(c), i) })
test('pauses are limited, and the sound just before one; the rest are left alone', () => { const d = deviceInput('Well, yes.'), before = (o) => !d.phones[o + 1] || d.phones[o + 1].p === 'SIL'; let free = 0; d.owner.forEach((o, k) => { if (o < 0 || o >= d.phones.length || d.phones[o].p === 'SIL' || before(o)) assert.ok(d.input.max[k] <= 16); else { free++; assert.equal(d.input.max[k], 1e4) } }); assert.ok(free > 3) })

test('phrases: nothing lost, never a scrap, never too long to wait for after an interruption', () => {
  for (const t of ['Hello.', 'Well, the garden was quiet, and the last of the light had just gone from the kitchen window. She waited there for a long time, listening to nothing in particular, and then went up to bed.', 'word '.repeat(90), 'Dr. Patel said no.', 'Yes.', '']) for (const o of [{}, { ahead: 3 }, { ahead: 9, rtf: .2 }, { rtf: .9 }]) {
    const p = splitPhrases(t, o); assert.equal(p.map((x) => x.text).join(' '), tokensOf(t).join(' ')); let n = 0; for (const x of p) { assert.equal(x.word, n); n += tokensOf(x.text).length; assert.ok(x.text.length <= 95) }
  }
})
test('phrases: silent, she starts with the least a person would say; already talking, she does not chop', () => {
  const t = 'Honestly, I would leave it until the morning and look at it again when you are rested.'
  assert.equal(splitPhrases(t)[0].text, 'Honestly,'); assert.ok(splitPhrases(t, { ahead: 3 })[0].text.length > 30)
  assert.equal(splitPhrases('Most people start with something simple because it is quicker to make.')[0].text, 'Most people start with something simple'); assert.equal(splitPhrases('Dr. Patel said no.').length, 1)
})
test('heard text is whole words, only those that sounded', () => {
  const text = 'One two — three.', w = wordTimes(4, [{ p: 'W', word: 0, t0: 0, t1: 200 }, { p: 'T', word: 1, t0: 200, t1: 400 }, { p: 'SIL', word: 2, t0: 400, t1: 600 }, { p: 'TH', word: 3, t0: 600, t1: 900 }])
  assert.equal(heardUpTo(text, w, 100), ''); assert.equal(heardUpTo(text, w, 210), 'One'); assert.equal(heardUpTo(text, w, 390), 'One two'); assert.equal(heardUpTo(text, w, 900), text)
})

test('greetings: within budget, times inside the sound, one entry per phone', { skip: !existsSync(new URL('greetings.json', assets)) }, () => {
  const g = JSON.parse(readFileSync(new URL('greetings.json', assets))); let n = 0
  for (const l of g.lines) { n += readFileSync(new URL(l.file, assets)).length; assert.equal(l.phones.filter((p) => p[0] !== 'SIL').length, phonesFor(l.text).filter((p) => p.p !== 'SIL').length, l.text); let at = 0; for (const p of l.phones) { assert.ok(p[3] >= at - 1 && p[4] >= p[3] && p[4] <= l.durationMs + 1); at = p[4] } }
  assert.ok(n < 81000, `${n} bytes`)
})
test('the packed voice opens in this code as it was packed', { skip: !existsSync(new URL('voice.json', assets)) }, async () => {
  const m = JSON.parse(readFileSync(new URL('voice.json', assets))); let seen = 0
  const b = await fetchGz(m.model.map(([f]) => new URL(f, assets).href), m.modelSize, (n) => { seen += n }, async (u) => new Response(readFileSync(new URL(u))))
  const u = unpack(b); assert.equal(seen, m.model.reduce((s, [, n]) => s + n, 0)); assert.equal(u.model.length, u.head.total); assert.equal(u.style.length, 400 * 256); assert.ok(u.style.every(Number.isFinite))
  for (const [f, n] of [...m.model, ...m.runtime]) { assert.ok(n < 16e6); assert.equal(readFileSync(new URL(f, assets)).length, n) }
})
test('the pause after a piece is whole even when the model made none of it', () => {
  const ph = phonesFor('Yes.'), { ids, owner } = toTokens(ph), x = Float32Array.from({ length: 12000 }, (_, i) => .3 * Math.sin(i / 20)), s = shape(x, ph, owner, ids.map(() => 20 / ids.length)), last = s.phones.filter((p) => p.p !== 'SIL').at(-1)
  assert.ok(Math.abs(s.durationMs - last.t1 - 340) < 2); assert.equal(s.samples.at(-1), 0); assert.equal(s.phones.at(-1).p, 'SIL'); assert.equal(s.phones.at(-1).t1, s.durationMs)
})
test('alignment keeps order and survives silence', () => {
  const x = new Float32Array(24000), ph = phonesFor('Yes, no.'), { ids, owner } = toTokens(ph), f = ids.map(() => 40 / ids.length)
  const s = shape(x, ph, owner, f); let at = 0; for (const p of s.phones) { assert.ok(p.t0 >= at && p.t1 >= p.t0); at = p.t0 }
  assert.equal(features(x).f.length, features(x).T * DIM)
})

test('the track of a line in several pieces: one smooth movement, with closures and accents', async () => {
  const v = await createVoice({ prefer: ['silent'] }), u = { id: 'x', words: tokensOf('Bob, please bring maps.') }, mk = (t, word) => { const phones = timePhones(phonesFor(t), {}); return { phones, word, ms: phones.at(-1).t1 } }
  u.parts = [mk('Bob,', 0), mk('please bring maps.', 1)]; v.lay(u); const k = u.track, join = u.parts[1].at
  assert.equal(k.durationMs, u.parts[0].ms + u.parts[1].ms); assert.ok(k.tailMs > 100); assert.equal(k.words.length, 4); assert.ok(k.accents.some((a) => a.t < join) && k.accents.some((a) => a.t > join)); assert.ok(k.accent(k.accents[0].t).nod > 0)
  const b = k.phones.find((p) => p.p === 'P' && p.t0 >= join); assert.ok(k.closure((b.t0 + b.t1) / 2) > .9, 'the lips are shut for the p after the join')
  let last = k.sample(-50), most = 0; for (let ms = -45; ms <= k.durationMs + k.tailMs; ms += 5) { const s = k.sample(ms); if (Math.abs(ms - join) < 60) most = Math.max(most, Math.abs(s.jawOpen - last.jawOpen)); last = s } assert.ok(most < .06, `jaw jumps ${most}`)
  const before = k.durationMs; u.parts[1].ms += 200; u.parts[1].track = null; v.lay(u); assert.equal(u.track, k); assert.equal(k.durationMs, before + 200); v.dispose()
})
test('levelling is loud and never clips', () => { const x = Float32Array.from({ length: 24000 }, (_, i) => Math.sin(i / 20) * (i > 8000 && i < 9000 ? 1.2 : .3)), y = level(x.slice()); assert.ok(Math.max(...y) <= .935 && Math.min(...y) >= -.935); assert.ok(Math.abs(y[20000] / x[20000] - 1.75) < .01) })
test('silent voice: order, position, words, heard text', async () => {
  const v = await createVoice({ prefer: ['silent'] }), log = []; v.on('start', (d) => log.push(['start', d.id, d.track.words.length, d.durationMs > 200])); v.on('end', (d) => log.push(['end', d.id]))
  v.say({ id: 'a', text: 'Hi.' }); v.say({ id: 'b', text: 'How are you today, my friend?' }); assert.equal(v.kind, 'silent'); assert.equal(v.exact, false)
  while (v.position()?.id !== 'b' || v.position().ms < 420) await tick(5)
  const r = await v.stop(); assert.match(r.heardText, /^Hi\. How/); assert.ok(r.heardText.length < 25); assert.equal(v.position(), null, 'no tail after a stop'); assert.deepEqual(log, [['start', 'a', 1, true], ['end', 'a'], ['start', 'b', 6, true]]); assert.equal(v.position(), null); v.dispose()
})
test('a new line takes over from the settling lips of the last, which are not heard text', async () => {
  const v = await createVoice({ prefer: ['silent'] }); await v.say({ id: 'a', text: 'Hi.' }).done; assert.equal(v.position().id, 'a'); assert.equal((await v.stop()).heardText, 'Hi.')
  await v.say({ id: 'b', text: 'Hi.' }).done; v.say({ id: 'c', text: 'Hello again.' }); assert.equal(v.position().id, 'c'); await v.stop(); v.dispose()
})
test('listeners may speak or stop from inside an event', async () => { const v = await createVoice({ prefer: ['silent'], providers: { silent: new SilentVoice({ speedup: 40 }) } }); let n = 0; v.on('end', () => { if (n++ < 2) v.say({ text: 'More.' }) }); await v.say({ text: 'One.' }).done; while (n < 3) await tick(5); assert.equal(v.speaking, false); v.dispose() })

const fakeTts = (script) => { const h = {}, calls = []; return { h, calls, onLine: (f) => { h.line = f }, onPosition: (f) => { h.pos = f }, onState: (f) => { h.state = f }, stop: async () => { calls.push('stop') }, add: ([l]) => { calls.push(l); return script(l, h) } } }
test("claude's voice: position follows its reports between them, never far ahead", async () => {
  let now = 1000; const t = fakeTts((l, h) => new Promise((r) => { h.go = () => { h.line({ id: l.id }); h.pos({ id: l.id, ms: 0 }) }; h.done = r })), c = new ClaudeVoice({ use: async () => t, clock: () => now }), v = await only(c); await tick()
  const seen = []; v.on('start', (d) => seen.push(d.id)); v.say({ id: 'x', text: 'Hello there, how are you?' }); await tick(); assert.equal(v.position(), null); assert.equal(t.calls[0].voice, 'buttery'); t.h.go(); assert.deepEqual(seen, ['x'])
  now += 80; assert.equal(Math.round(v.position().ms), 80); now += 5000; assert.equal(Math.round(v.position().ms), 250); t.h.pos({ id: t.calls[0].id, ms: 900 }); now += 50; assert.equal(Math.round(v.position().ms), 950)
  const r = await v.stop(); assert.match(r.heardText, /^Hello there/); assert.ok(t.calls.includes('stop')); v.dispose()
})
test('a refusal is final: silence, never another voice', async () => {
  const t = fakeTts(() => Promise.reject({ code: 'not_granted' })), said = [], browser = { kind: 'browser', state: 'ready', usable: true, group: 'browser', say: (u) => said.push(u), dispose() {} }
  const v = await createVoice({ prefer: ['claude', 'browser', 'silent'], greetings: false, player: new Player({ Ctx: null }), providers: { claude: new ClaudeVoice({ use: async () => t }), browser, silent: new SilentVoice({ speedup: 40 }) } }); await tick()
  const by = []; v.on('start', (d) => by.push(d.kind)); await v.say({ text: 'One.' }).done; await v.say({ text: 'Two.' }).done; assert.deepEqual(by, ['silent', 'silent']); assert.equal(said.length, 0); assert.equal(v.kind, 'silent'); v.dispose()
})
test('a fault moves on to the next voice; a Stop by the viewer hushes everything', async () => {
  let mode = 'upstream_error'; const t = fakeTts(() => Promise.reject(mode === 'stopped' ? { code: 'stopped', reason: 'viewer_stopped' } : { code: mode })), browser = { kind: 'browser', state: 'ready', usable: true, group: 'browser', say: (u, s) => { s.plan([{ phones: [{ p: 'AH', word: 0, t0: 0, t1: 50 }], word: 0 }]); s.start(); setTimeout(s.end, 5) }, position: () => null, dispose() {} }
  const v = await createVoice({ prefer: ['claude', 'browser', 'silent'], greetings: false, player: new Player({ Ctx: null }), providers: { claude: new ClaudeVoice({ use: async () => t }), browser, silent: new SilentVoice({ speedup: 40 }) } }); await tick()
  const by = []; v.on('start', (d) => by.push(d.kind)); await v.say({ text: 'One.' }).done; mode = 'busy'; await v.say({ text: 'Two.' }).done; mode = 'stopped'; assert.deepEqual(await v.say({ text: 'Three.' }).done, { spoken: false, heard: '' }); await v.say({ text: 'Four.' }).done
  assert.deepEqual(by, ['browser', 'silent', 'silent'], 'three was never heard, so it never starts'); assert.ok(v.status.muted); v.dispose()
})
test('Stop pressed just after she finished: the next line is not said by the browser instead', async () => {
  const t = fakeTts((l, h) => { h.line({ id: l.id }); return Promise.resolve({ playedMs: 400 }) }), said = [], browser = { kind: 'browser', state: 'ready', usable: true, group: 'browser', say: (u) => said.push(u), dispose() {} }
  const v = await createVoice({ prefer: ['claude', 'browser', 'silent'], greetings: false, player: new Player({ Ctx: null }), providers: { claude: new ClaudeVoice({ use: async () => t }), browser, silent: new SilentVoice({ speedup: 40 }) } }); await tick()
  await v.say({ text: 'One.' }).done; t.h.state({ state: 'idle', reason: 'viewer_stopped' }); await v.say({ text: 'Two.' }).done; assert.equal(said.length, 0); assert.ok(v.status.muted)
  t.h.state({ state: 'idle', reason: 'not_granted' }); assert.ok(v.status.refused); v.dispose()
})
test('cut off part-way by the platform: only the heard words count', async () => {
  let stop; const t = fakeTts((l, h) => new Promise((_, no) => { h.line({ id: l.id }); h.pos({ id: l.id, ms: 700 }); stop = () => no({ code: 'stopped', reason: 'interrupted' }) })), v = await only(new ClaudeVoice({ use: async () => t })); await tick()
  let end; v.on('end', (d) => { end = d }); const u = v.say({ text: 'I went to the shop and then I came all the way home again.' }); await tick(); stop(); const r = await u.done
  assert.equal(r.spoken, true); assert.match(end.heard, /^I went/); assert.ok(end.heard.length < 25, end.heard); assert.equal(end.complete, false); v.dispose()
})
test('a long line has a time for every word before its later pieces are made', async () => {
  class W { constructor() { W.last = this } postMessage(m) { W.sent = (W.sent ?? []).concat(m) } terminate() {} }
  const real = globalThis.fetch; globalThis.fetch = async () => new Response('{}'); const added = [], player = { Ctx: class {}, busy: false, ahead: () => 0, unlock() {}, add: (x, r, seg) => added.push(seg), position: () => null, stop: async () => {}, dispose() {} }
  try {
    const d = new DeviceVoice({ base: 'http://x/', player, WorkerImpl: W }), v = await createVoice({ prefer: ['device', 'silent'], greetings: false, player, providers: { device: d } }); let at; v.on('start', (s) => { at = s })
    v.say({ id: 'x', text: 'That is a good question, and I would like to think about it for a while before I answer, if that is all right with you.' }); while (!W.sent) await tick(1)
    d.onState = () => v.pump(); W.last.onmessage({ data: { type: 'ready', rtf: .4, sampleRate: 24000 } }); const m = W.sent.filter((x) => x.type === 'say'); assert.equal(m.length, 1, 'one piece at a time')
    W.last.onmessage({ data: { type: 'said', key: m[0].key, samples: new Float32Array(48000), durationMs: 2000, ms: 800, phones: m[0].phones.map((p, i, a) => ({ ...p, t0: i * 2000 / a.length, t1: (i + 1) * 2000 / a.length })) } }); added[0].onStart()
    assert.equal(at.track.words.length, 26); at.track.words.forEach((w, i, a) => assert.ok(Number.isFinite(w.t0) && w.t0 >= (a[i - 1]?.t0 ?? 0), `word ${i}`)); assert.ok(at.durationMs > 4000); assert.equal(at.track.exact, false); v.dispose()
    // a page that forbids a worker from a file: tried once more from a blob, then given up
    W.sent = null; const e = new DeviceVoice({ base: 'http://x/', player, WorkerImpl: W }); await e.load(); const first = W.last; first.onerror({}); while (W.last === first) await tick(1); assert.equal(e.state, 'loading'); W.last.onerror({}); assert.equal(e.state, 'dead')
  } finally { globalThis.fetch = real }
})
test('browser voice: a word boundary puts the mouth on that word; British women first', async () => {
  let now = 0, u; const c = new BrowserVoice({ synth: { getVoices: () => [], speak: (x) => { if (x.text) u = x }, cancel() {} }, Utterance: class { constructor(t) { this.text = t } }, clock: () => now }), v = await only(c)
  let track; v.on('start', (d) => { track = d.track }); v.say({ id: 'x', text: 'Hello there, my friend.' }); u.onstart(); u.onboundary({ name: 'word', charIndex: 13 }); assert.equal(Math.round(v.position().ms), Math.round(track.words[2].t0)); now = 900; u.onend(); assert.equal(v.position().id, 'x'); assert.ok(v.position().ms >= track.durationMs, 'the lips are given time to settle'); await tick(track.tailMs + 30); assert.equal(v.position(), null); v.dispose()
  assert.equal(chooseVoice([{ name: 'Samantha', lang: 'en-US' }, { name: 'Daniel', lang: 'en-GB' }, { name: 'Google UK English Female', lang: 'en-GB' }]).name, 'Google UK English Female'); assert.equal(chooseVoice([{ name: 'Anna', lang: 'de-DE' }]), null)
})

test('her pace changes every voice from the next line on, and back again', async () => {
  const silent = new SilentVoice({}), v = await createVoice({ prefer: ['silent'], greetings: false, providers: { silent } })
  assert.equal(v.pace, 1); v.pace = 1.18; assert.ok(Math.abs(silent.rate - 1.18) < 1e-9); v.pace = 1; assert.ok(Math.abs(silent.rate - 1) < 1e-9); v.dispose()
})
