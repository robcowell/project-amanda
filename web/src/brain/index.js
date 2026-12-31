// The conversation: what is said, when, and what the face is told about it.
//
//   const c = createConversation({ think, voice, emit, classify })
//   c.begin(); c.greet({ text }); await c.userSaid(text); await c.interrupt(); c.history
//
// think({ messages, text, signal, onText({ text, delta }) }) -> Promise<text>
//   `messages` is the whole request; `text` is only what the person just said, for a
//   backend that keeps its own history. Optional extras on the function itself:
//   think.interrupted({ heard })  told what was really heard, after a barge-in
//   think.mayAsk                  true while a consent question may be on screen
// classify({ userText, reply, signal }) -> Promise<{ preset, intensity } | null>
//
// One reply is one utterance on the wire however many phrases it is spoken in:
// speech.prepare once, speech.started at the first audible sound, and speech.completed when
// the text has ended and the queue is empty. A gap between two phrases is not the end.

import { createStates } from './protocol.js'
import { PhraseSegmenter, speakable } from './segmenter.js'
import { History } from './history.js'
import { heardOf } from './heard.js'
import { direction, MIN_REPLY_CHARS } from './director.js'

export { envelope } from './protocol.js'
export { PhraseSegmenter } from './segmenter.js'

// Whole words only: a bare "Hmm." comes out of her voice as "Again".
const FILLERS = ['Let me think.', 'Let me see.']
const DEFAULTS = {
  fadeMs: 80,
  fillerAfterMs: 2500,
  // A short reply can end before the classifier answers. Its answer may still land this long
  // after her last word, as the expression left on her face.
  classifyGraceMs: 1200,
  lingerMs: 900,
  settleMs: 900,
  attendMs: 5000,
  // Give up on a phrase the voice never reports on, rather than freeze mid-turn.
  lostVoiceMs: 20000,
}

export function createConversation({ think, voice, emit, classify = null, options = {} }) {
  const opt = { ...DEFAULTS, ...options }
  const history = new History(opt.history)
  const listeners = new Map()
  const fire = (name, data) => { for (const f of listeners.get(name) ?? []) { try { f(data) } catch (e) { console.error(e) } } }
  const states = createStates(emit, (state, before) => fire('state', { state, before }))

  let serial = 0
  let turn = null        // the utterance in progress, from the question to her last word
  let lingering = null   // a finished one whose expression may still land
  let stopping = null
  let fillerCount = 0
  let settleTimer = 0

  // ---- voice ------------------------------------------------------------------------ //

  const phraseOf = (id) => turn?.phrases.find((p) => p.id === id)

  voice.on('start', ({ id, durationMs }) => {
    const p = phraseOf(id)
    if (!p || p.started) return
    p.started = true
    turn.lastVoiceAt = Date.now()
    fire('phrase', { id, text: p.text, kind: p.filler ? 'filler' : turn.kind, turn: turn.id })
    if (p.filler || turn.speaking) return
    turn.speaking = true
    turn.timing.firstSound = performance.now()
    fire('timing', { turn: turn.id, kind: turn.kind, ...turn.timing })
    emit('speech.started', { utterance_id: turn.id, audio_channel: 'stream', ...(durationMs > 0 && { duration_ms: Math.round(durationMs) }) })
    states.enter('speaking')
    if (turn.direction) emit('performance.update', turn.direction)
  })

  voice.on('end', ({ id, heard, complete: whole }) => {
    const p = phraseOf(id)
    if (!p || p.ended) return
    // A line the voice lost part-way through, or never made a sound of, was not heard in full.
    if (whole === false && typeof heard === 'string') p.heard = heard
    p.ended = true
    turn.lastVoiceAt = Date.now()
    settleIfDone(turn)
  })

  function speak(t, text, { filler = false } = {}) {
    const clean = speakable(text)
    if (!clean) return
    const p = { id: `${t.id}.${t.phrases.length}`, text: clean, filler, started: false, ended: false }
    t.phrases.push(p)
    if (!filler && !t.prepared) {
      t.prepared = true
      clearTimeout(t.fillerTimer)
      t.timing.firstPhrase = performance.now()
      emit('speech.prepare', { utterance_id: t.id })
    }
    // Synchronous all the way from the caller: on a phone the greeting must reach the
    // voice inside the tap that allowed it to make a sound.
    voice.say({ id: p.id, text: clean, preset: t.direction?.preset ?? 'warm' })
  }

  function newTurn(kind) {
    endLinger()
    clearTimeout(settleTimer)
    const t = {
      id: `u_${++serial}`, kind, phrases: [], ctl: new AbortController(), prepared: false, speaking: false,
      textDone: false, over: false, direction: null, classified: false, timing: { asked: performance.now() },
      lastVoiceAt: Date.now(),
    }
    t.finished = new Promise((r) => { t.resolve = r })
    turn = t
    return t
  }

  const live = (t) => t === turn && !t.over

  function settleIfDone(t) {
    if (live(t) && t.textDone && t.phrases.every((p) => p.ended)) complete(t)
  }

  function closeTurn(t) {
    t.over = true
    turn = null
    clearTimeout(t.fillerTimer)
    clearInterval(t.watch)
  }

  function complete(t) {
    closeTurn(t)
    if (t.prepared) {
      if (t.speaking) emit('speech.completed', { utterance_id: t.id })
      else emit('speech.cancelled', { utterance_id: t.id, reason: 'error', fade_ms: 0 })
    }
    // Only phrases that made a sound: one the voice failed on was not said.
    const spoken = t.phrases.filter((p) => !p.filler)
    const text = spoken.filter((p) => p.started).map((p) => p.heard ?? p.text).filter(Boolean).join(' ')
    const lost = spoken.some((p) => !p.started || p.heard !== undefined)
    if (text && !t.unkept) history.assistant(text, { interrupted: lost })
    if (lost && t.kind === 'reply' && !t.unkept) think.interrupted?.({ heard: text })
    if (text) fire('said', { turn: t.id, text, kind: t.kind, interrupted: lost })
    t.timing.done = performance.now()
    linger(t)
    t.resolve({ text, interrupted: false })
  }

  // ---- after her last word ------------------------------------------------------------ //

  function linger(t) {
    if (!t.speaking || !t.classifying || t.direction) return settle(t)
    lingering = t
    t.lingerTimer = setTimeout(() => settle(t), opt.classifyGraceMs)
  }
  function endLinger() {
    if (!lingering) return
    clearTimeout(lingering.lingerTimer)
    lingering.ctl.abort()
    lingering = null
  }
  function settle(t) {
    if (lingering === t) endLinger()
    t.ctl.abort()
    if (turn) return
    states.enter('settling')
    clearTimeout(settleTimer)
    settleTimer = setTimeout(() => { if (!turn) states.enter('attentive') }, opt.settleMs)
  }

  // ---- the emotion classifier ----------------------------------------------------------- //

  // Beside the utterance, never in front of it. Any failure leaves the state's own envelope.
  function considerDirection(t, reply, final) {
    if (t.classified || !classify || !reply.trim() || (!final && reply.length < MIN_REPLY_CHARS)) return
    t.classified = t.classifying = true
    Promise.resolve()
      .then(() => classify({ userText: t.userText, reply, signal: t.ctl.signal }))
      .then((answer) => {
        const update = direction(answer)
        if (!update || t.ctl.signal.aborted) return
        t.direction = update
        fire('direction', { turn: t.id, ...update })
        if (lingering === t) {
          clearTimeout(t.lingerTimer)
          emit('performance.update', update)
          t.lingerTimer = setTimeout(() => settle(t), opt.lingerMs)
        } else if (live(t) && t.speaking) emit('performance.update', update)
        // Not speaking yet: held until speech.started, so it cannot override the thinking face.
      })
      .catch(() => {})
      .finally(() => { t.classifying = false; if (lingering === t && !t.direction) settle(t) })
  }

  // A filler has to be instant. A voice still being downloaded would hold the reply up behind it.
  const canFill = () => {
    const device = voice.status?.voices?.find((v) => v.kind === 'device')
    return voice.kind !== 'silent' && (!voice.status || (voice.kind === 'device' && device?.state === 'ready'))
  }

  // ---- turns ------------------------------------------------------------------------------ //

  async function userSaid(input) {
    const text = String(input ?? '').trim()
    if (!text) return null
    while (turn || stopping) await interrupt()

    const t = newTurn('reply')
    t.userText = text
    t.userMessage = history.user(text)
    fire('user', { turn: t.id, text })
    states.enter('thinking')

    const segmenter = new PhraseSegmenter()
    let reply = ''
    const onText = ({ delta }) => {
      if (!live(t) || !delta) return
      if (!reply) t.timing.firstText = performance.now()
      reply += delta
      for (const phrase of segmenter.feed(delta)) speak(t, phrase)
      considerDirection(t, reply, false)
    }
    if (!think.mayAsk) t.fillerTimer = setTimeout(() => {
      if (live(t) && !t.prepared && canFill()) speak(t, FILLERS[fillerCount++ % FILLERS.length], { filler: true })
    }, opt.fillerAfterMs)

    let failure = null
    try {
      const whole = await think({ messages: history.forRequest(), text, signal: t.ctl.signal, onText })
      // A backend that cannot stream resolves with text it never passed to onText.
      if (typeof whole === 'string' && whole.startsWith(reply)) onText({ delta: whole.slice(reply.length) })
    } catch (e) {
      failure = e ?? {}
    }
    if (!live(t)) return t.finished   // interrupted; that path owns the ending

    if (failure) return failed(t, failure, reply)
    const tail = segmenter.flush()
    if (tail) speak(t, tail)
    if (!t.prepared) return failed(t, { code: 'empty_completion' }, '')
    considerDirection(t, reply, true)
    textDone(t)
    return t.finished
  }

  function textDone(t) {
    t.textDone = true
    t.watch = setInterval(() => {
      if (!live(t)) return clearInterval(t.watch)
      if (voice.position?.()) t.lastVoiceAt = Date.now()
      else if (Date.now() - t.lastVoiceAt > opt.lostVoiceMs && !globalThis.document?.hidden) complete(t)
    }, 1000)
    settleIfDone(t)
  }

  /** Claude failed. A refusal withdraws what was said; anything else lets her finish the
   *  whole phrases that arrived. `failure.say` is one line for her to speak about it. */
  async function failed(t, failure, reply) {
    const refused = failure.code === 'refused'
    clearTimeout(t.fillerTimer)
    if (refused) { t.classified = true; t.direction = null; t.ctl.abort() }   // nor a face for withdrawn words
    if (refused && t.prepared) {
      const uid = t.id
      emit('speech.cancelled', { utterance_id: uid, reason: 'error', fade_ms: opt.fadeMs })
      // A new id for anything she says next, so late events for the old phrases mean nothing.
      t.phrases = []
      t.id = `u_${++serial}`
      t.prepared = t.speaking = false
      fire('withdrawn', { turn: uid })
      stopping = voice.stop({ fadeMs: opt.fadeMs }).catch(() => ({}))
      await stopping
      stopping = null
      if (!live(t)) return t.finished
    }
    // With nothing usable said, the question leaves history too: asking it again starts clean,
    // and a refused message would otherwise be declined with every later one.
    const nothingSaid = refused || !t.prepared
    if (nothingSaid) { history.remove(t.userMessage); t.unkept = true }
    fire('error', { turn: t.id, code: failure.code ?? 'upstream_error', reason: failure.reason, userText: t.userText, nothingSaid })
    if (failure.say) speak(t, failure.say)
    if (!t.phrases.length) {
      closeTurn(t)
      t.ctl.abort()
      states.enter('attentive')
      t.resolve({ text: '', failed: true })
      return t.finished
    }
    if (!nothingSaid) considerDirection(t, reply, true)
    textDone(t)
    return t.finished
  }

  /** A line she says unprompted. Call it synchronously from the tap. `keep: false` leaves it
   *  out of what Claude is told, for test lines. */
  function greet({ text, keep = true }) {
    if (turn) return turn.finished
    const t = newTurn('greeting')
    t.unkept = !keep
    speak(t, text)
    textDone(t)
    return t.finished
  }

  /** The face is told first, then the sound fades, then history gets only what was heard. */
  function interrupt({ reason = 'barge_in' } = {}) {
    if (stopping) return turn ? stopping.then(() => interrupt({ reason })) : stopping
    const t = turn
    if (!t) return Promise.resolve(null)
    if (t.prepared) emit('speech.cancelled', { utterance_id: t.id, reason, fade_ms: opt.fadeMs })
    closeTurn(t)
    t.ctl.abort()
    states.enter('listening')
    stopping = (async () => {
      let heard = ''
      try {
        const r = await voice.stop({ fadeMs: opt.fadeMs })
        // A filler is hers but not part of the reply: whatever of it was heard is not kept.
        const fillers = t.phrases.filter((p) => p.filler && p.started).map((p) => p.text).join(' ')
        const heardText = fillers && r?.heardText?.startsWith(fillers) ? r.heardText.slice(fillers.length) : r?.heardText
        heard = heardOf(t.phrases.filter((p) => !p.filler), { heardText, heard: r?.heard })
      } catch (e) { console.warn('voice.stop failed', e) }
      if (heard && !t.unkept) history.assistant(heard, { interrupted: true })
      if (t.kind === 'reply') think.interrupted?.({ heard })
      if (heard) fire('said', { turn: t.id, text: heard, kind: t.kind, interrupted: true })
      stopping = null
      clearTimeout(settleTimer)
      settleTimer = setTimeout(() => { if (!turn && !typing) states.enter('attentive') }, opt.attendMs)
      t.resolve({ text: heard, interrupted: true })
      return { heard }
    })()
    return stopping
  }

  let typing = false, sessionId = ''
  return {
    begin(id = 's_' + Math.random().toString(36).slice(2, 10)) {
      sessionId = id
      emit('session.started', { session_id: sessionId })
      emit('user.detected', { present: true })
      states.enter('attentive')
    },
    greet, userSaid, interrupt,
    /** The person is typing or dictating. She listens, but it does not cut her off. */
    userTyping(on) {
      typing = on
      if (turn || stopping) return
      if (on) { clearTimeout(settleTimer); endLinger(); states.enter('listening') }
      else if (states.state === 'listening') states.enter('attentive')
    },
    on(name, fn) { (listeners.get(name) ?? listeners.set(name, new Set()).get(name)).add(fn); return () => listeners.get(name).delete(fn) },
    get history() { return history.messages },
    restore(messages) { for (const m of messages ?? []) m.role === 'user' ? history.user(String(m.content)) : history.assistant(String(m.content)) },
    get state() { return states.state },
    get busy() { return !!turn },
    async end(reason = 'user_left') { await interrupt({ reason: 'shutdown' }); emit('session.ended', { session_id: sessionId, reason }) },
  }
}
