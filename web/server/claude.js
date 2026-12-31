// The two Claude calls: the reply, streamed, and the emotion classifier beside it.
// Both hold their worst case on the ledger before anything is sent.
import Anthropic from '@anthropic-ai/sdk'
import { CLASSIFIER_PRESETS, CONVERSATION_SYSTEM, INTERRUPTION_NOTE, PERFORMANCE_SYSTEM, classifierPrompt } from '../src/brain/prompts.js'
import { direction } from '../src/brain/director.js'
import { isPriced, priceOf, usageCost, worstCase } from './prices.js'

// On a policy decline the API retries on another model inside the same call. Models without
// a fallback (Sonnet 5, Haiku 5.5) accept the field and simply stay declined.
const FALLBACK_BETA = 'server-side-fallback-2026-07-01'

const UNHEARD_NOTE = 'You were interrupted before the person heard any of your last reply. Do not refer to it.'
export const NOTES = { partly: INTERRUPTION_NOTE, unheard: UNHEARD_NOTE }

const bytes = value => Buffer.byteLength(typeof value === 'string' ? value : JSON.stringify(value))

export class OverBudget extends Error {}

export function createClaude({ config, apiKey, ledger, log, baseURL, now = Date.now }) {
  // The key is passed in, and the SDK's logger is kept quiet: at "debug" it prints bodies.
  const client = new Anthropic({ apiKey, authToken: null, baseURL, logLevel: 'warn', maxRetries: 1, timeout: config.firstEventMs })
  for (const model of [config.model, config.classifierModel]) {
    if (model !== 'none' && !isPriced(model)) log({ t: 'warning', what: `no price known for ${model}; counting it at the dearest rate` })
  }

  // The desktop version found Sonnet 5 accepts `role: "system"` inside the conversation; the
  // documentation says it does not. So: try, and if it is refused once, never again.
  let systemNotes = true
  let brokenUntil = 0

  const system = greeted => greeted
    ? `${CONVERSATION_SYSTEM}\n\nYou have already greeted them, out loud, with: "${config.greeting}" Do not greet them again.`
    : CONVERSATION_SYSTEM

  function replyRequest(history, { note, greeted }) {
    const prompt = system(greeted)
    const messages = history.map(({ role, content }) => ({ role, content }))
    const last = messages.at(-1)
    // One cache mark, on the newest thing said, and only once the conversation is long enough
    // for this model to cache: the next turn then reads everything up to here at a tenth of
    // the price. The system prompt alone never reaches the minimum, so it gets no mark.
    // The note goes after the mark, so dropping it next turn does not spoil the cache.
    const tokens = bytes(prompt + messages.map(m => m.content).join('')) / 3.5
    const text = { type: 'text', text: last.content }
    if (tokens >= priceOf(config.model).cacheFrom) text.cache_control = { type: 'ephemeral' }
    last.content = [text]
    if (note && systemNotes) messages.push({ role: 'system', content: NOTES[note] })
    else if (note) last.content.push({ type: 'text', text: `(Note from the app, not said by the person: ${NOTES[note]})` })

    const request = {
      model: config.model,
      max_tokens: config.maxTokens,
      system: prompt,
      messages,
      stream: true,
      // `thinking` is never sent: disabling it can put stage business into the spoken text.
      // Effort is the lever.
      betas: [FALLBACK_BETA],
      fallbacks: 'default',
    }
    if (!/haiku-4/.test(config.model)) request.output_config = { effort: config.effort }
    return request
  }

  /** Runs one request under a hold, and settles it with the real usage, or with a cautious
   *  guess when the stream was cut before Claude reported any. */
  async function run(request, { signal, timeoutMs, onEvent, onCost }) {
    const size = bytes(request.system) + bytes(request.messages) + (request.output_config?.format ? 600 : 0)
    const result = { model: request.model, stop: null, usage: {}, usd: 0 }
    if (signal?.aborted) return result
    const most = worstCase(request.model, size, request.messages.length, request.max_tokens)
    const settle = request.stream ? await ledger.holdSoon(most, 3000, signal) : ledger.hold(most)
    if (!settle) throw new OverBudget('daily cap')

    const abort = new AbortController()
    const cancel = () => abort.abort()
    signal?.addEventListener('abort', cancel, { once: true })
    if (signal?.aborted) cancel()
    let timedOut = false
    const expire = () => { timedOut = true; cancel() }
    let stall = setTimeout(expire, timeoutMs ?? config.firstEventMs)
    const deadline = setTimeout(expire, timeoutMs ?? config.turnMs)

    const { usage } = result
    const take = seen => { for (const [k, v] of Object.entries(seen ?? {})) if (v !== null) usage[k] = v }
    let started = false
    let startedAt = 0
    let reached = false
    let complete = false
    let written = 0

    try {
      const options = { signal: abort.signal, ...(timeoutMs && { maxRetries: 0, timeout: timeoutMs }) }
      reached = true
      if (request.stream) {
        const stream = await client.beta.messages.create(request, options)
        for await (const event of stream) {
          if (!timeoutMs) { clearTimeout(stall); stall = setTimeout(expire, config.stallMs) }
          if (event.type === 'message_start') { started = true; startedAt = now(); take(event.message.usage); result.model = event.message.model ?? result.model }
          if (event.type === 'content_block_delta') written += bytes(event.delta.text ?? event.delta.thinking ?? event.delta.signature ?? '')
          if (event.type === 'message_delta') { take(event.usage); result.stop = event.delta.stop_reason ?? result.stop; result.details = event.delta.stop_details }
          if (event.type === 'message_stop') complete = true
          if (abort.signal.aborted) break
          onEvent(event)
        }
        // The SDK ends the loop quietly on an abort, and on a connection that was cut cleanly.
        if (!complete && !abort.signal.aborted) throw new Error('stream ended early')
      } else {
        const message = await client.messages.create(request, options)
        started = complete = true
        take(message.usage)
        result.stop = message.stop_reason
        result.content = message.content
      }
      if (timedOut) throw new Error('timed out')
      brokenUntil = 0
      return result
    } catch (error) {
      if (timedOut) throw new Error('timed out')
      if (signal?.aborted) return result
      // An answer with a status and no message was refused at the door, and is not billed.
      if (error instanceof Anthropic.APIError && error.status) reached = started
      // A bad key or an unknown model fails for everyone; stop letting people in for a minute.
      if ([401, 403, 404].includes(error?.status) && request.stream) brokenUntil = now() + 60_000
      throw error
    } finally {
      clearTimeout(stall)
      clearTimeout(deadline)
      signal?.removeEventListener('abort', cancel)
      if (complete) result.usd = usageCost(result.model, usage)
      else if (started) {
        // Thinking is billed but arrives as nothing at all until it is over, so time counts too:
        // 100 tokens a second is faster than these models usually write.
        const byTime = Math.ceil((now() - startedAt) / 10)
        usage.output_tokens = Math.min(request.max_tokens, Math.max(usage.output_tokens ?? 0, Math.ceil(written / 2.5) + 50, byTime))
        result.usd = usageCost(result.model, { ...usage, iterations: null })
        result.guessed = true
      } else if (reached) {
        Object.assign(usage, { input_tokens: Math.ceil(size / 3), output_tokens: 50 })
        result.usd = usageCost(request.model, usage)
        result.guessed = true
      }
      settle(result.usd)
      onCost?.(result.usd)
    }
  }

  return {
    get broken() { return now() < brokenUntil },

    /** Streams a reply. Resolves to { stop, usage, usd, ... }; `stop` is null if aborted. */
    async reply(history, { note = null, greeted = false, signal, onText, onCost }) {
      const attempt = () => run(replyRequest(history, { note, greeted }), {
        signal, onCost,
        onEvent: event => { if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') onText(event.delta.text) },
      })
      const usedSystemRole = note && systemNotes
      try { return await attempt() } catch (error) {
        if (!usedSystemRole || !(error instanceof Anthropic.BadRequestError)) throw error
        systemNotes = false
        log({ t: 'warning', what: `${config.model} refused a system message inside the conversation; notes go in the user turn from now on` })
        return attempt()
      }
    },

    /** How the reply should be delivered: a performance.update payload, or null. Never throws. */
    async mood(userText, reply, { signal, onCost }) {
      const model = config.classifierModel
      if (model === 'none' || !reply.trim()) return null
      const request = {
        model,
        max_tokens: 128,
        system: PERFORMANCE_SYSTEM,
        messages: [{ role: 'user', content: classifierPrompt(userText, reply) }],
        output_config: {
          format: {
            type: 'json_schema',
            schema: {
              type: 'object',
              properties: { preset: { type: 'string', enum: CLASSIFIER_PRESETS }, intensity: { type: 'number' } },
              required: ['preset', 'intensity'],
              additionalProperties: false,
            },
          },
        },
      }
      // One right answer and nothing to reason about, on the clock. Haiku 4.5 does not think
      // unless asked and rejects `effort`; everything newer thinks unless told not to.
      if (/haiku-5|sonnet-5$/.test(model)) request.thinking = { type: 'disabled' }
      if (!/haiku-4/.test(model)) request.output_config.effort = 'low'
      try {
        const result = await run(request, { signal, onCost, timeoutMs: config.moodMs })
        if (signal?.aborted || result.stop !== 'end_turn') return null
        return direction(JSON.parse(result.content.find(block => block.type === 'text').text))
      } catch (error) {
        if (!signal?.aborted && !(error instanceof OverBudget)) log({ t: 'mood_failed', why: describe(error) })
        return null
      }
    },
  }
}

/** Enough to act on, and never the message text: an API error can quote what was said. */
export function describe(error) {
  if (error instanceof Anthropic.APIError) return [error.constructor.name, error.status, error.type].filter(Boolean).join(' ')
  // Only our own plain Errors have text known to be harmless; a JSON error quotes its input.
  return error?.constructor === Error ? error.message : [error?.name, error?.code].filter(Boolean).join(' ')
}
