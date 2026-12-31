import test from 'node:test'
import assert from 'node:assert/strict'
import { createConversation } from '../src/brain/index.js'
import { PhraseSegmenter, speakable } from '../src/brain/segmenter.js'
import { heardOf } from '../src/brain/heard.js'
import { History } from '../src/brain/history.js'
import { direction } from '../src/brain/director.js'
import { createClaudeBrain, connectClaudePage } from '../src/brain/claudePage.js'
import { createServerBrain } from '../src/brain/server.js'
import { fakeVoice, fakeSample } from './brain-fakes.mjs'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const feed = (seg, text, size = 5) => {
  const out = []
  for (let i = 0; i < text.length; i += size) out.push(...seg.feed(text.slice(i, i + size)))
  const tail = seg.flush()
  return tail ? [...out, tail] : out
}
const eachSize = (text, want, opt) => { for (const size of [1, 2, 3, 5, 7, 40, 999]) assert.deepEqual(feed(new PhraseSegmenter(opt), text, size), want, `chunks of ${size}`) }

// ---- segmenter, ported from tests/test_claude.py --------------------------------------- //

test('sentences become phrases, whatever the chunk size', () => {
  eachSize('One thing. Then another. And a third.', ['One thing.', 'Then another.', 'And a third.'])
})
test('abbreviations, decimals and initials do not end a sentence', () => {
  eachSize('Dr. Patel said so. He was right.', ['Dr. Patel said so.', 'He was right.'])
  eachSize('It was 3.14 exactly. Nobody expected that.', ['It was 3.14 exactly.', 'Nobody expected that.'])
  eachSize('That was J. R. R. Tolkien. Obviously.', ['That was J. R. R. Tolkien.', 'Obviously.'])
  eachSize('Fruit, e.g. apples. Good.', ['Fruit, e.g. apples.', 'Good.'])
  eachSize('Come at 7 p.m. sharp. Good.', ['Come at 7 p.m. sharp.', 'Good.'])
})
test('ordinary words that look like abbreviations still end one', () => {
  eachSize("No. That isn't it.", ['No.', "That isn't it."])
  eachSize('It is No. 5 today. Good.', ['It is No. 5 today.', 'Good.'])
  eachSize('So do I. Really.', ['So do I.', 'Really.'])
  eachSize('It was 1984. Good book.', ['It was 1984.', 'Good book.'])
})
test('a long clause splits at a comma; a short one does not', () => {
  const p = feed(new PhraseSegmenter(), 'Well I suppose the honest answer is that nobody really knows, and that is the interesting part of it.')
  assert.equal(p.length, 2)
  assert.ok(p[0].endsWith(','))
  eachSize('Well, yes.', ['Well, yes.'])
})
test('a runaway phrase is broken at a word', () => {
  const p = feed(new PhraseSegmenter({ maxPhraseChars: 100 }), 'and '.repeat(200))
  assert.ok(p.length > 1 && p.every((x) => x.length <= 100 && !x.endsWith('an')))
})
test('the first phrase may be shorter than the rest', () => {
  const reply = 'It rained most of the morning, but it cleared up around three. And so on.'
  const first = (seg) => { let n = 0; for (const w of reply.match(/\s*\S+/g)) { n++; const p = seg.feed(w); if (p.length) return [n, p[0]] } }
  const [a, pa] = first(new PhraseSegmenter()), [b, pb] = first(new PhraseSegmenter({ firstPhraseChars: 40 }))
  assert.ok(a < b && pa.length < pb.length && pa.endsWith(','))
  assert.ok(!feed(new PhraseSegmenter({ firstPhraseChars: 10 }), 'Yes, quite. Well, I suppose so.').includes('Well,'))
})
test('flush is empty when nothing is pending, and lone punctuation is never a phrase', () => {
  const s = new PhraseSegmenter()
  assert.deepEqual(s.feed('Done.'), ['Done.'])
  assert.equal(s.flush(), null)
  assert.deepEqual(feed(new PhraseSegmenter(), 'Well... maybe.', 1), ['Well.', 'maybe.'])
  assert.deepEqual(feed(new PhraseSegmenter(), 'Well... maybe.', 99), ['Well...', 'maybe.'])
})
test('nothing a synthesiser would read out literally gets through', () => {
  assert.equal(speakable('**Sure**, [smiles] that *works* 😀.'), 'Sure, that works .')
})

// ---- small parts --------------------------------------------------------------------------- //

test('heardOf accepts a report of the whole utterance or of one phrase', () => {
  const ps = [{ text: 'Dr. Patel said so.', started: true, ended: true }, { text: 'He was right, I think.', started: true }, { text: 'Never heard.' }]
  assert.equal(heardOf(ps, { heardText: 'He was' }), 'Dr. Patel said so. He was')
  assert.equal(heardOf(ps, { heardText: 'Dr. Patel said so. He was right,' }), 'Dr. Patel said so. He was right,')
  assert.equal(heardOf(ps, { heardText: '' }), 'Dr. Patel said so.')
  assert.equal(heardOf([{ text: 'Hello there.', started: true }], { heardText: '' }), '')
})
test('heardOf after a pause in the stream, when the report covers only the last few phrases', () => {
  const ps = [{ id: 1, text: 'One two.', started: true, ended: true }, { id: 2, text: 'Three four.', started: true, ended: true }, { id: 3, text: 'Five six seven eight.', started: true }]
  assert.equal(heardOf(ps, { heardText: 'Three four. Five six' }), 'One two. Three four. Five six')
  assert.equal(heardOf(ps, { heardText: 'Three four. Five six', heard: [{ id: 2, text: 'Three four.' }, { id: 3, text: 'Five six' }] }), 'One two. Three four. Five six')
})
test('a direction is clamped, and nonsense is dropped', () => {
  assert.equal(direction({ preset: 'warm', intensity: 0.9 }).intensity, 0.45)
  assert.equal(direction({ preset: 'warm', intensity: -1 }).intensity, 0)
  for (const bad of [null, {}, { preset: 'ecstatic', intensity: 0.2 }, { preset: 'warm', intensity: 'lots' }, { preset: 'warm' }]) assert.equal(direction(bad), null)
})
test('history is capped from the front', () => {
  const h = new History({ maxMessages: 4 })
  for (let i = 0; i < 10; i++) h.user('m' + i)
  assert.deepEqual(h.messages.map((m) => m.content), ['m6', 'm7', 'm8', 'm9'])
})

// ---- the conversation ------------------------------------------------------------------------ //

function rig({ reply = 'Hello there. It is good to see you.', think, classify = null, voiceOpt, options } = {}) {
  const wire = [], events = []
  const voice = fakeVoice({ onStop: () => wire.push('voice.stop'), ...voiceOpt })
  const emit = (event, payload) => wire.push([event, payload])
  think ??= async ({ onText }) => { onText({ delta: reply, text: reply }); return reply }
  const calls = []
  const spy = Object.assign((a) => { calls.push(a); return think(a) }, { interrupted: think.interrupted, mayAsk: think.mayAsk })
  const c = createConversation({ think: spy, voice, emit, classify, options: { settleMs: 5, lingerMs: 5, classifyGraceMs: 60, attendMs: 30, ...options } })
  for (const n of ['said', 'error', 'phrase', 'withdrawn']) c.on(n, (d) => events.push([n, d]))
  c.begin()
  const names = () => wire.map((w) => (typeof w === 'string' ? w : w[0]))
  return { c, voice, wire, events, calls, names }
}

test('a turn: thinking, one utterance over several phrases, then settling', async () => {
  const { c, names, wire } = rig()
  const r = await c.userSaid('Hi')
  assert.equal(r.text, 'Hello there. It is good to see you.')
  for (const once of ['assistant.thinking_started', 'assistant.thinking_ended', 'speech.prepare', 'speech.started', 'speech.completed']) assert.equal(names().filter((n) => n === once).length, 1, once)
  const at = (n) => names().indexOf(n)
  assert.ok(at('assistant.thinking_started') < at('speech.prepare') && at('speech.prepare') < at('speech.started') && at('speech.started') < at('speech.completed'))
  const ids = new Set(wire.filter((w) => w[0].startsWith?.('speech.')).map((w) => w[1].utterance_id))
  assert.equal(ids.size, 1)
  assert.deepEqual(c.history.map((m) => m.role), ['user', 'assistant'])
  await sleep(15)
  assert.equal(c.state, 'attentive')
})

test('a gap between phrases is not the end of the utterance', async () => {
  const think = async ({ onText }) => { onText({ delta: 'One thing. ' }); await sleep(60); onText({ delta: 'Then another.' }) }
  const { c, names } = rig({ think, voiceOpt: { msPerWord: 5 } })
  await c.userSaid('Hi')
  assert.equal(names().filter((n) => n === 'speech.completed').length, 1)
  assert.equal(c.history.at(-1).content, 'One thing. Then another.')
})

test('interrupted mid-phrase: the face is told first, history keeps the heard words, Claude gets the note once', async () => {
  const { c, names, calls, voice } = rig({ reply: 'One two three four five six seven eight nine ten. This was never heard at all.', voiceOpt: { msPerWord: 20 } })
  const first = c.userSaid('Hi')
  while (!voice.position() || voice.position().ms < 70) await sleep(3)
  const second = c.userSaid('Wait, stop')
  const r = await first
  assert.ok(r.interrupted)
  assert.ok(names().indexOf('speech.cancelled') < names().indexOf('voice.stop'))
  assert.match(r.text, /^One two three/)
  assert.ok(!/ten|never/.test(r.text), r.text)
  await second
  assert.deepEqual(c.history.map((m) => m.role), ['user', 'assistant', 'user', 'assistant'])
  assert.equal(c.history[1].content, r.text)
  assert.match(calls[1].messages.at(-1).content, /^Wait, stop[\s\S]*You were interrupted/)
  assert.equal(calls[1].text, 'Wait, stop')
  assert.equal(c.history[2].content, 'Wait, stop', 'the note is not stored')
  await c.userSaid('And now?')
  assert.doesNotMatch(calls[2].messages.at(-1).content, /interrupted/)
})

test('interrupted while thinking: nothing was said, so no reply and no note', async () => {
  let aborted = false
  const think = ({ signal, messages }) => messages.length > 1 ? Promise.resolve('Fine.') : new Promise((_, no) => signal.addEventListener('abort', () => { aborted = true; no({ code: 'cancelled' }) }))
  const { c, calls } = rig({ think })
  c.userSaid('First')
  await sleep(5)
  await c.userSaid('Second')
  assert.ok(aborted)
  assert.deepEqual(c.history.map((m) => m.content), ['First', 'Second', 'Fine.'])
  assert.doesNotMatch(calls[1].messages.at(-1).content, /interrupted/)
})

test('a line the voice lost part-way is kept only as far as it was heard, and Claude is told', async () => {
  const voice = fakeVoice(), on = voice.on
  // The real voice reports { heard, complete } on every end; the second line breaks after two words.
  const lossy = { ...voice, on: (n, f) => on(n, n !== 'end' ? f : (e) => f(e.text.startsWith('Two') ? { ...e, heard: 'Two more', complete: false } : { ...e, heard: e.text, complete: true })) }
  const told = []
  const think = Object.assign(async (a) => { told.push(a); return told.length === 1 ? 'One thing. Two more things went missing here.' : 'Fine.' }, { interrupted: (e) => told.push(e) })
  const d = createConversation({ think, voice: lossy, emit() {}, options: { settleMs: 5, attendMs: 5 } })
  await d.userSaid('Hi')
  assert.equal(d.history.at(-1).content, 'One thing. Two more')
  assert.deepEqual(told[1], { heard: 'One thing. Two more' })
  await d.userSaid('Go on')
  assert.match(told[2].messages.at(-1).content, /heard only the part/)
})

test('text arriving after an interruption is ignored', async () => {
  let late
  const think = async ({ onText }) => { onText({ delta: 'One two three. ' }); late = onText; await sleep(80); return 'One two three. Four five six.' }
  const { c, voice } = rig({ think, voiceOpt: { msPerWord: 20 } })
  c.userSaid('Hi')
  await sleep(30)
  await c.interrupt()
  late({ delta: 'Four five six.' })
  await sleep(80)
  assert.equal(voice.said.length, 1)
  assert.ok(!c.busy)
})

test('a short reply is still classified, and clamped, even after her last word', async () => {
  const classify = async () => { await sleep(40); return { preset: 'mildly_amused', intensity: 0.8 } }
  const { c, wire } = rig({ reply: 'Yes.', classify, voiceOpt: { msPerWord: 5 } })
  await c.userSaid('Really?')
  await sleep(80)
  const updates = wire.filter((w) => w[0] === 'performance.update').map((w) => w[1])
  const i = updates.findIndex((u) => u.preset === 'mildly_amused')
  assert.equal(updates[i]?.intensity, 0.45)
  assert.equal(updates.at(-1).preset, 'neutral_attentive', 'and then she settles')
})

test('a direction that beats her voice waits for speech.started', async () => {
  const { c, names, wire } = rig({ classify: async () => ({ preset: 'warm', intensity: 0.11 }), voiceOpt: { leadMs: 30 } })
  await c.userSaid('Hi')
  const i = wire.findIndex((w) => w[1]?.intensity === 0.11)
  assert.ok(i > names().indexOf('speech.started'))
})

test('the classifier starts at 120 characters, beside the speech, and its failure is silent', async () => {
  let seen
  const think = async ({ onText }) => { for (let i = 0; i < 30; i++) onText({ delta: 'word word ' }); seen = true; onText({ delta: 'end.' }) }
  let at
  const { c, events } = rig({ think, classify: async ({ reply }) => { at = reply.length; throw { code: 'invalid_json' } } })
  await c.userSaid('Hi')
  assert.ok(seen && at === 120, String(at))
  assert.equal(events.filter((e) => e[0] === 'error').length, 0)
})

test('refused after partial text: words withdrawn, neither side kept, one spoken line', async () => {
  const think = async ({ onText }) => { onText({ delta: 'Sure, here is how you do that. ' }); await sleep(20); throw { code: 'refused', say: 'Let us not.' } }
  const { c, events, voice, names } = rig({ think, voiceOpt: { msPerWord: 20 } })
  await c.userSaid('Bad thing')
  assert.deepEqual(c.history, [])
  assert.ok(events.some((e) => e[0] === 'withdrawn'))
  assert.equal(voice.said.at(-1).text, 'Let us not.')
  assert.equal(names().filter((n) => n === 'speech.cancelled').length, 1)
  assert.ok(!c.busy)
})

test('rate limited before any text: the question comes back, and she is left attentive', async () => {
  const { c, events } = rig({ think: async () => { throw { code: 'rate_limited' } } })
  await c.userSaid('Hi')
  const e = events.find((x) => x[0] === 'error')[1]
  assert.deepEqual([e.code, e.nothingSaid, e.userText], ['rate_limited', true, 'Hi'])
  assert.equal(c.state, 'attentive')
  assert.deepEqual(c.history, [])
})

test('the filler only covers a long wait, is never history, and not under a consent question', async () => {
  const slow = async ({ onText }) => { await sleep(60); onText({ delta: 'Here it is.' }) }
  const a = rig({ think: slow, options: { fillerAfterMs: 20 } })
  await a.c.userSaid('Hi')
  assert.deepEqual(a.voice.said.map((s) => s.text), ['Let me think.', 'Here it is.'])
  assert.equal(a.c.history.at(-1).content, 'Here it is.')
  const b = rig({ think: Object.assign((x) => slow(x), { mayAsk: true }), options: { fillerAfterMs: 20 } })
  await b.c.userSaid('Hi')
  assert.deepEqual(b.voice.said.map((s) => s.text), ['Here it is.'])
})

test('interrupted during a filler: no word of the reply was heard', async () => {
  const { c, voice } = rig({ think: ({ signal }) => new Promise((_, no) => signal.addEventListener('abort', () => no({ code: 'cancelled' }))), options: { fillerAfterMs: 5 }, voiceOpt: { msPerWord: 60 } })
  c.userSaid('Hi')
  while (!voice.position()) await sleep(3)
  assert.equal((await c.interrupt()).heard, '')
  assert.deepEqual(c.history.map((m) => m.role), ['user'])
})

test('the greeting reaches the voice inside the tap, and is remembered', async () => {
  const { c, voice } = rig()
  const p = c.greet({ text: "Hi, I'm Amanda." })
  assert.equal(voice.said.length, 1)
  await p
  assert.deepEqual(c.history, [{ role: 'assistant', content: "Hi, I'm Amanda." }])
})

test('typing puts her in listening, but does not cut her off', async () => {
  const { c } = rig({ voiceOpt: { msPerWord: 10 } })
  c.userTyping(true)
  assert.equal(c.state, 'listening')
  const p = c.userSaid('Hi')
  await sleep(20)
  c.userTyping(true)
  assert.equal(c.state, 'speaking')
  await p
})

// ---- claude.ai page adapter -------------------------------------------------------------------- //

test('the page adapter sends what the capability accepts', async () => {
  const sample = fakeSample({ reply: 'Hello there.', delayMs: 1 })
  const brain = createClaudeBrain(sample)
  const voice = fakeVoice()
  const c = createConversation({ think: brain.think, classify: brain.classify, voice, emit() {} })
  await c.greet({ text: 'Hi.' })
  assert.ok(brain.think.mayAsk)
  await c.userSaid('One')
  await c.userSaid('Two')
  const [, options] = sample.calls[0]
  assert.deepEqual([options.model, options.effort, options.modelTier, options.cache], ['claude-sonnet-5', 'low', 'default', false])
  assert.equal(brain.info.applied, 'claude-sonnet-5')
  assert.ok(!brain.think.mayAsk)
  assert.ok(sample.jsonCalls.length >= 1 && sample.jsonCalls[0][1].modelTier === 'quick')
})
test('a viewer who says no is not asked again', async () => {
  const sample = fakeSample({ error: { code: 'not_granted' } })
  const brain = createClaudeBrain(sample)
  const go = () => brain.think({ messages: [{ role: 'user', content: 'x' }], onText() {} })
  await assert.rejects(go, (e) => e.code === 'not_granted')
  await assert.rejects(go, (e) => e.code === 'not_granted')
  assert.equal(sample.calls.length, 1)
  assert.equal(await connectClaudePage({ claude: { use: async () => null } }), null)
  assert.equal(await connectClaudePage({ claude: undefined }), null)
})

// ---- session server adapter ----------------------------------------------------------------------- //

function fakeServer(script) {
  const got = []
  class WS {
    constructor(url) { this.url = url; this.readyState = 0; setTimeout(() => { this.readyState = 1; this.onopen() }, 1) }
    send(d) { const m = JSON.parse(d); got.push(m); script(m, (r) => setTimeout(() => this.onmessage({ data: JSON.stringify(r) }), 1), this) }
    close(code = 1000) { this.readyState = 3; setTimeout(() => this.onclose({ code }), 1) }
  }
  return { got, WebSocketImpl: WS, fetchImpl: async () => ({ ok: true, json: async () => ({ token: 't', ws: '/ws' }) }) }
}
test('the server adapter: token, turn, direction, and the heard words go back', async () => {
  const s = fakeServer((m, reply) => {
    if (m.type === 'hello') reply({ type: 'ready', resume: 'r1', turn: 0, greeting: 'Hi.', limits: {} })
    if (m.type === 'user') {
      reply({ type: 'delta', turn: m.turn, text: 'One two three four ' }); reply({ type: 'delta', turn: m.turn, text: 'five six seven.' })
      reply({ version: 1, event: 'performance.update', payload: { preset: 'warm', intensity: 0.33, transition_ms: 450 } })
      reply({ type: 'done', turn: m.turn, stop: 'end' })
    }
  })
  const brain = createServerBrain({ url: 'https://amanda.example/', ...s })
  const { c, voice, wire } = rig({ think: brain.think, classify: brain.classify, voiceOpt: { msPerWord: 20 } })
  c.userSaid('Hello')
  while (!voice.position() || voice.position().ms < 50) await sleep(3)
  await c.interrupt()
  assert.deepEqual(s.got.map((m) => m.type), ['hello', 'user', 'interrupt'])
  assert.equal(s.got[1].text, 'Hello')
  assert.match(s.got[2].heard, /^One two/)
  assert.equal(s.got[2].turn, 1)
  assert.ok(wire.some((w) => w[1]?.intensity === 0.33))
})
test('the server adapter: refusal speaks its line, and a cut connection is resumed', async () => {
  let drop = true
  const s = fakeServer((m, reply, ws) => {
    if (m.type === 'hello') reply({ type: 'ready', resume: 'r1', turn: 0, limits: {} })
    if (m.type !== 'user') return
    if (m.text === 'bad') return reply({ type: 'done', turn: m.turn, stop: 'refusal', say: 'Not that.' })
    if (drop) { drop = false; return ws.close(1006) }
    reply({ type: 'delta', turn: m.turn, text: 'Back again.' }); reply({ type: 'done', turn: m.turn, stop: 'end' })
  })
  const brain = createServerBrain({ url: 'https://amanda.example/', ...s })
  const { c, voice, events } = rig({ think: brain.think, classify: brain.classify })
  await c.userSaid('bad')
  assert.equal(voice.said.at(-1).text, 'Not that.')
  await c.userSaid('hello')
  assert.equal(events.filter((e) => e[0] === 'error').at(-1)[1].code, 'upstream_error')
  const r = await c.userSaid('again')
  assert.equal(r.text, 'Back again.')
  assert.equal(s.got.filter((m) => m.type === 'hello')[1].resume, 'r1')
})

test('the server adapter: an error naming the turn ends it, so nothing hangs', async () => {
  const s = fakeServer((m, reply) => {
    if (m.type === 'hello') reply({ type: 'ready', resume: 'r1', turn: 0, limits: { textChars: 1000 } })
    if (m.type === 'user') reply({ type: 'error', code: 'message', message: 'too long', fatal: false, turn: m.turn })
  })
  const brain = createServerBrain({ url: 'https://amanda.example/', ...s })
  const { c, events } = rig({ think: brain.think, classify: brain.classify })
  await c.userSaid('x'.repeat(1200))
  assert.equal(events.find((e) => e[0] === 'error')[1].code, 'too_long')
  assert.ok(!c.busy)
})
