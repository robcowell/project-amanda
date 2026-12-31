// One conversation: its history, its turn in flight, and its limits. It outlives a dropped
// socket for a couple of minutes, because phones change networks.
import { envelope } from '../src/brain/protocol.js'
import { MIN_REPLY_CHARS } from '../src/brain/director.js'
import { OverBudget, describe } from './claude.js'
import { newId } from './tokens.js'

export const SAY = {
  refusal: "I'd rather not get into that one. Is there something else you'd like to talk about?",
  error: 'Sorry, I lost my train of thought. Could you say that again?',
  session: "I've really enjoyed this, but that's all the time I have for now. Come back and see me.",
  day: "I've done a lot of talking today and I need to stop there. Come back tomorrow.",
}

// Oldest messages go in blocks, not one by one: every trim changes the start of the prompt,
// and so throws away the cache.
const MAX = { messages: 120, chars: 48_000 }
const KEEP = { messages: 80, chars: 32_000 }

const kept = /[\p{L}\p{N}\p{M}]/u

/** The beginning of `reply` that matches what the client says was heard, cut at a whole word.
 *  The client's text is only a measuring stick: what is recorded is always her own words, so
 *  a tampered client cannot write lines for her. */
export function heardPart(reply, heard) {
  const wanted = [...String(heard).toLowerCase()].filter(c => kept.test(c))
  let matched = 0
  let end = 0 // just after the last matched character
  let word = 0 // just after the last whole word
  let at = 0
  for (const c of reply) {
    if (kept.test(c)) {
      if (matched === wanted.length || c.toLowerCase() !== wanted[matched]) break
      matched += 1
      end = at + c.length
    } else if (/\s/.test(c)) word = end
    at += c.length
  }
  // Stopped inside a word ("it" of "it's"): give up its beginning.
  if (/^['\u2019-]?[\p{L}\p{N}\p{M}]/u.test(reply.slice(end))) end = word
  if (!end) return ''
  return reply.slice(0, end) + /^[^\s\p{L}\p{N}]*/u.exec(reply.slice(end))[0]
}

export class Session {
  constructor({ config, claude, visitors, visitor, greeted, log, now = Date.now, onEnd }) {
    Object.assign(this, { config, claude, visitors, visitor, greeted, log, now, onEnd })
    this.id = newId('s')
    this.history = []
    this.lastTurn = 0
    this.turns = 0
    this.usd = 0
    this.recent = [] // when the last minute's turns began
    this.current = null // the turn being streamed
    this.last = null // the finished turn, still open to an `interrupt`
    this.note = null // 'partly' | 'unheard', for the next request only
    this.look = null // the last performance.update, for a resume
    this.startedAt = this.activeAt = now()
    this.droppedAt = null
    this.link = null // { send, close }
    this.ended = false
  }

  get limits() {
    const { textChars, sessionTurns, idleS, sessionMinutes } = this.config
    return {
      textChars, idleS, turnsLeft: Math.max(0, sessionTurns - this.turns),
      secondsLeft: Math.max(0, Math.round(sessionMinutes * 60 - (this.now() - this.startedAt) / 1000)),
    }
  }

  attach(link, ready) {
    const resumed = this.link !== null || this.droppedAt !== null
    if (this.current) this.#close(this.current, 'dropped')
    if (this.link) this.#part('replaced', 4009)
    Object.assign(this, { link, droppedAt: null, activeAt: this.now() })
    this.#send({ type: 'ready', ...ready, resumed, turn: this.lastTurn, greeting: this.config.greeting, limits: this.limits })
    this.#emit('avatar.reset')
    this.#emit('session.started', { session_id: this.id })
    if (resumed && this.look) this.#emit('performance.update', this.look)
  }

  /** The socket went. Stop paying for a reply nobody is receiving, and wait for a resume. */
  detach(link) {
    if (this.link !== link || this.ended) return
    this.link = null
    this.droppedAt = this.now()
    const turn = this.current
    if (turn) this.#close(turn, 'dropped')
    this.last?.mood.abort()
  }

  end(reason, code = 1000) {
    if (this.ended) return
    this.ended = true
    this.current?.abort.abort()
    this.current?.mood.abort()
    this.current = null
    this.last?.mood.abort()
    if (this.link) this.#part(reason, code)
    this.history = []
    this.log({ t: 'ended', s: this.id, reason, turns: this.turns, usd: round(this.usd), seconds: Math.round((this.now() - this.startedAt) / 1000) })
    this.onEnd(this)
  }

  /** Called every second or so. */
  sweep() {
    const now = this.now()
    if (this.droppedAt !== null) {
      if (now - this.droppedAt > this.config.resumeS * 1000) this.end('user_left')
    } else if (!this.current && now - this.activeAt > this.config.idleS * 1000) this.end('idle', 4008)
  }

  // --------------------------------------------------------------- //

  /** Returns an error code, or undefined when the turn was accepted. */
  user(n, text) {
    if (this.current || n <= this.lastTurn) return 'turn'
    const now = this.now()
    this.recent = this.recent.filter(at => at > now - 60_000)
    if (this.recent.length >= this.config.turnsPerMinute) return 'rate'
    this.recent.push(now)
    this.activeAt = now
    this.lastTurn = n
    this.last?.mood.abort()
    this.last = null

    const { sessionTurns, sessionMinutes, sessionUsd, ipDailyUsd } = this.config
    if (this.turns >= sessionTurns || now - this.startedAt > sessionMinutes * 60_000 || this.usd >= sessionUsd) return this.#limit(n, SAY.session)
    if (this.visitors.get(this.visitor).usd >= ipDailyUsd) return this.#limit(n, SAY.day)

    this.turns += 1
    const asked = { role: 'user', content: text }
    this.history.push(asked)
    this.#trim()
    const turn = { n, asked, text: '', abort: new AbortController(), mood: new AbortController(), moodSent: false, thinking: true, at: now, firstAt: null }
    this.current = turn
    this.#emit('assistant.thinking_started')
    void this.#run(turn)
  }

  /** §13's rule, over a wire: she stops, and the history keeps only what was heard. */
  interrupt(n, heard) {
    if (this.current?.n === n) {
      const turn = this.current
      turn.text = heardPart(turn.text, heard)
      this.note = turn.text ? 'partly' : 'unheard'
      this.#close(turn, 'interrupted')
      this.last = null
    } else if (this.last?.n === n) {
      this.activeAt = this.now()
      const { reply, mood, text } = this.last
      mood.abort()
      const part = heardPart(text, heard)
      if (part.length < text.length) {
        this.note = part ? 'partly' : 'unheard'
        if (part) reply.content = part
        else this.history.splice(this.history.indexOf(reply), 1)
      }
      this.last = null
    }
  }

  // --------------------------------------------------------------- //

  async #run(turn) {
    const { note } = this
    this.note = null
    let result
    let failure
    try {
      result = await this.claude.reply(this.history, {
        note, greeted: this.greeted, signal: turn.abort.signal,
        onCost: usd => this.#charge(usd),
        onText: text => {
          if (this.current !== turn || !text) return
          this.#speak(turn)
          turn.text += text
          this.#send({ type: 'delta', turn: turn.n, text })
          if (turn.text.length >= MIN_REPLY_CHARS) this.#direct(turn)
        },
      })
    } catch (error) { failure = error }
    this.#record(turn, result, failure)
    // Interrupted, dropped or ended meanwhile: whoever did that has already closed the turn.
    if (this.current !== turn) return

    if (failure instanceof OverBudget) {
      this.#speak(turn)
      return this.#limit(turn.n, SAY.day)
    }
    if (result?.stop === 'refusal') {
      // The whole exchange goes: left in, it would have the next turn declined as well.
      turn.text = ''
      turn.mood.abort()
      this.history.splice(this.history.indexOf(turn.asked), 1)
      return this.#close(turn, 'refusal', SAY.refusal)
    }
    if (failure || !turn.text.trim()) return this.#close(turn, 'error', SAY.error)
    this.#direct(turn)
    this.#close(turn, result.stop === 'max_tokens' ? 'length' : 'end')
  }

  #speak(turn) {
    if (!turn.thinking) return
    turn.thinking = false
    turn.firstAt = this.now()
    this.#emit('assistant.thinking_ended')
  }

  /** The one way a turn finishes: whatever it holds by now is what she said. */
  #close(turn, stop, say) {
    this.current = null
    turn.abort.abort()
    if (stop === 'interrupted' || stop === 'dropped') turn.mood.abort()
    this.#speak(turn)
    const text = turn.text.trim()
    if (text) {
      const reply = { role: 'assistant', content: text }
      this.history.push(reply)
      this.last = { n: turn.n, reply, text, mood: turn.mood }
    }
    turn.stop = stop
    this.activeAt = this.now()
    this.#send({ type: 'done', turn: turn.n, stop, ...(say && { say }) })
  }

  #limit(n, say) {
    this.#send({ type: 'done', turn: n, stop: 'limit', say })
    this.end('limit', 4010)
  }

  /** Once per turn, beside the reply, never in front of it. */
  #direct(turn) {
    if (turn.moodSent || turn.mood.signal.aborted) return
    turn.moodSent = true
    void this.claude.mood(turn.asked.content, turn.text, { signal: turn.mood.signal, onCost: usd => this.#charge(usd) }).then(look => {
      if (!look || turn.mood.signal.aborted) return
      this.look = look
      this.#emit('performance.update', look)
    })
  }

  #charge(usd) {
    this.usd += usd
    this.visitors.spend(this.visitor, usd)
  }

  #trim() {
    let chars = this.history.reduce((n, m) => n + m.content.length, 0)
    if (this.history.length <= MAX.messages && chars <= MAX.chars) return
    // The newest message is always the person's, so this stops there at the latest.
    while (this.history.length > 1 && (this.history.length > KEEP.messages || chars > KEEP.chars || this.history[0].role !== 'user')) {
      chars -= this.history.shift().content.length
    }
  }

  #record(turn, result, failure) {
    const { usage = {}, usd = 0, guessed, model, stop } = result ?? {}
    this.log({
      t: 'turn', s: this.id, turn: turn.n, stop: turn.stop ?? stop ?? 'error', model, why: failure && describe(failure),
      first_ms: turn.firstAt && turn.firstAt - turn.at, total_ms: this.now() - turn.at,
      in: usage.input_tokens, cache_write: usage.cache_creation_input_tokens, cache_read: usage.cache_read_input_tokens,
      out: usage.output_tokens, usd: result && round(usd), guessed,
      // The only route to what was said, and off unless asked for.
      ...(this.config.logTranscripts && { user: turn.asked.content, reply: turn.text }),
    })
  }

  #part(reason, code) {
    this.#emit('session.ended', { session_id: this.id, reason })
    const { link } = this
    this.link = null
    link.close(code, reason)
  }

  #emit(event, payload = {}) { this.#send(envelope(event, payload, this.now() / 1000)) }
  #send(message) { this.link?.send(message) }
}

const round = usd => Math.round(usd * 1e6) / 1e6
