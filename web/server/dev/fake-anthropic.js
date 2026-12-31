// A stand-in for api.anthropic.com, for tests and for running without a key. It streams the
// same events in the same order, counts tokens and cache hits by the published rules, and
// rejects what the real one rejects, so a request that passes here has a fair chance there.
// Token counts are an estimate: 3.3 characters each, for English on the current tokenizer.
import { createServer } from 'node:http'

export const REPLIES = [
  "It rained most of the morning, but it cleared up by lunch. I like it when the light changes like that. Have you been outside yet today?",
  "That makes sense. I'd probably start with the smallest piece, get it working, and only then worry about the rest. It's less daunting that way, and you find out early if you were wrong.",
  "Honestly, I'm not sure. I've heard people argue it both ways, and they both sound convincing until the other one starts talking.",
  "Oh, that's a lovely thing to have done. I hope they knew how much trouble you went to.",
  "Well, the short version is that bread needs time more than it needs effort. You mix it, you leave it alone, and most of the work happens while you're asleep.",
]

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const tokens = text => Math.ceil(text.length / 3.3)
const flat = content => typeof content === 'string' ? content : content.map(block => block.text).join('')
const CACHE_MIN = { 'claude-sonnet-5': 1024, 'claude-haiku-4-5': 4096 }

/**
 * Behaviour is chosen by a word in the newest thing the person said, `[slow]` and so on, or by
 * `mode(body)`. Known: slow, refusal, refusal-late, overload, overload-late, disconnect, hang,
 * stall, long, empty, unpaid.
 * `stamp` replaces every piece of text with the time it was sent.
 */
export function createFakeAnthropic({ firstMs = 0, tokenMs = 0, piece = 12, systemRole = true, mode, thinkTokens = 0, slowMs = 1500, moodMs = 0, replies = REPLIES, stamp = false } = {}) {
  const cache = new Map() // the text up to a cache mark -> tokens
  const fake = { requests: [], aborted: 0, streams: 0, billed: { calls: 0 } }
  let turn = 0

  function problem(body, headers) {
    const { model = '', messages = [] } = body
    if (!headers['x-api-key'] && !headers.authorization) return [401, 'authentication_error', 'x-api-key header is required']
    if (!(body.max_tokens > 0)) return [400, 'invalid_request_error', 'max_tokens: Field required']
    if (['temperature', 'top_p', 'top_k'].some(key => key in body)) return [400, 'invalid_request_error', 'sampling parameters are not supported']
    if (body.thinking?.type === 'enabled' && !/haiku-4/.test(model)) return [400, 'invalid_request_error', 'thinking.enabled is not supported on this model']
    if (body.output_config?.effort && /haiku-4/.test(model)) return [400, 'invalid_request_error', 'effort is not supported on this model']
    if ('fallbacks' in body && !String(headers['anthropic-beta']).includes('server-side-fallback-2026-07-01')) return [400, 'invalid_request_error', 'fallbacks: Extra inputs are not permitted']
    if (messages[0]?.role !== 'user') return [400, 'invalid_request_error', 'messages: first message must use the "user" role']
    for (const [i, m] of messages.entries()) {
      if (!flat(m.content).trim()) return [400, 'invalid_request_error', `messages.${i}: text content blocks must be non-empty`]
      if (m.role !== 'system') continue
      if (!systemRole) return [400, 'invalid_request_error', "role 'system' is not supported on this model"]
      if (messages[i - 1]?.role !== 'user' || (messages[i + 1] && messages[i + 1].role !== 'assistant')) return [400, 'invalid_request_error', `messages.${i}: misplaced system message`]
    }
    if (messages.at(-1).role === 'assistant') return [400, 'invalid_request_error', 'This model does not support assistant message prefill']
    return null
  }

  function usageFor(body) {
    const min = CACHE_MIN[body.model] ?? 512
    let prefix = body.system ?? ''
    let read = 0
    let marked = 0
    for (const m of body.messages) {
      for (const block of typeof m.content === 'string' ? [{ text: m.content }] : m.content) {
        prefix += `\u0000${m.role}\u0000${block.text}`
        const size = tokens(prefix) + 4
        if (cache.has(prefix)) read = Math.max(read, size)
        if (block.cache_control && size >= min) { cache.set(prefix, size); marked = size }
      }
    }
    const total = tokens(prefix) + 4 * body.messages.length
    return { input_tokens: Math.max(1, total - Math.max(read, marked)), cache_creation_input_tokens: Math.max(0, marked - read), cache_read_input_tokens: read }
  }

  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const body = JSON.parse(raw)
    fake.requests.push(body)
    const fail = (status, type, message, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', ...headers })
      res.end(JSON.stringify({ type: 'error', error: { type, message } }))
    }
    const bad = problem(body, req.headers)
    if (bad) return fail(...bad)

    const asked = flat(body.messages.findLast(m => m.role === 'user').content)
    const usage = usageFor(body)
    const bill = output => {
      fake.billed.calls += 1
      for (const [k, v] of Object.entries({ ...usage, output_tokens: output })) fake.billed[k] = (fake.billed[k] ?? 0) + v
    }
    const id = `msg_fake_${fake.requests.length}`

    if (!body.stream) {
      const sad = /sorry|afraid|sad/i.test(asked)
      const text = JSON.stringify({ preset: sad ? 'concerned' : /lovely|like/i.test(asked) ? 'warm' : 'neutral_attentive', intensity: sad ? 0.7 : 0.18 })
      await sleep(moodMs)
      if (res.destroyed) return
      bill(tokens(text))
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({
        id, type: 'message', role: 'assistant', model: body.model, content: [{ type: 'text', text }],
        stop_reason: 'end_turn', stop_sequence: null, stop_details: null, usage: { ...usage, output_tokens: tokens(text) },
      }))
    }

    const how = mode?.(body) ?? /\[([a-z-]+)\]/.exec(asked)?.[1] ?? 'normal'
    if (how === 'overload') return fail(529, 'overloaded_error', 'Overloaded')
    if (how === 'unpaid') return fail(401, 'authentication_error', 'invalid x-api-key')

    fake.streams += 1
    let open = true
    res.on('close', () => { if (!res.writableFinished) fake.aborted += 1; open = false; fake.streams -= 1 })
    const send = (type, data) => open && res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', 'request-id': `req_fake_${id}` })
    if (how === 'hang') return res.flushHeaders()

    send('message_start', { message: { id, type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { ...usage, output_tokens: 1 } } })
    send('ping', {})
    if (thinkTokens) {
      send('content_block_start', { index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } })
      send('content_block_delta', { index: 0, delta: { type: 'signature_delta', signature: 'x'.repeat(thinkTokens * 3) } })
      send('content_block_stop', { index: 0 })
    }
    await sleep(how === 'slow' ? slowMs : firstMs)
    const index = thinkTokens ? 1 : 0
    const finish = (stop_reason, output, extra = {}) => {
      bill(output)
      send('message_delta', { delta: { stop_reason, stop_sequence: null, stop_details: null, ...extra }, usage: { ...usage, output_tokens: output, iterations: null } })
      send('message_stop', {})
      if (open) res.end()
    }
    const declined = { stop_details: { type: 'refusal', category: 'cyber', explanation: 'Declined.' } }
    if (how === 'refusal') return finish('refusal', 0, declined)
    if (how === 'empty') return finish('max_tokens', body.max_tokens)

    const text = how === 'long' ? `${replies.join(' ')} `.repeat(8000) : replies[turn++ % replies.length]
    send('content_block_start', { index, content_block: { type: 'text', text: '' } })
    const chars = how === 'long' ? 4000 : piece
    let sent = 0
    while (sent < text.length && open) {
      const next = text.slice(sent, sent + chars)
      sent += next.length
      // For the load test: each piece says when it left.
      send('content_block_delta', { index, delta: { type: 'text_delta', text: stamp ? `${(performance.timeOrigin + performance.now()).toFixed(3)} ` : next } })
      if (sent > text.length / 3) {
        if (how === 'disconnect') return res.destroy()
        if (how === 'stall') return
        if (how === 'overload-late') { send('error', { error: { type: 'overloaded_error', message: 'Overloaded' } }); return res.end() }
        if (how === 'refusal-late') return finish('refusal', tokens(text.slice(0, sent)), declined)
      }
      await sleep(tokenMs)
    }
    if (!open) return
    send('content_block_stop', { index })
    finish('end_turn', tokens(text) + thinkTokens)
  })

  return Object.assign(fake, {
    listen: (port = 0) => new Promise(resolve => server.listen(port, '127.0.0.1', () => resolve(fake.url = `http://127.0.0.1:${server.address().port}`))),
    close: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections() }),
  })
}
