// Our own session server (web/server/README.md has the messages). The key, the history and
// the classifier live there; this turns them into the same think/classify pair.

const HELLO = new Set([1000, 4001, 4008, 4009, 4010])   // closes that need a new conversation

export function createServerBrain({ url, greeted = true, WebSocketImpl = globalThis.WebSocket, fetchImpl = (...a) => fetch(...a), helloMs = 8000 }) {
  const base = new URL(url, globalThis.location?.href)
  const info = { limits: null, greeting: null }
  let socket = null, opening = null, resume = null, lastTurn = 0
  let job = null            // the reply being streamed
  let direct = null         // { turn, promise, resolve } for performance.update
  let asked = null          // the last question's turn number, once the server has it

  const fail = (code, extra) => ({ code, ...extra })

  async function token() {
    let res, body
    try {
      res = await fetchImpl(new URL('/api/session', base), { method: 'POST', credentials: 'omit' })
      body = await res.json()
    } catch { throw fail('upstream_error') }
    if (!res.ok) {
      const code = body?.error?.code
      throw fail({ rate: 'rate_limited', busy: 'busy', resting: 'resting' }[code] ?? 'unavailable', { retryAfterS: body?.error?.retryAfterS })
    }
    return body
  }

  function connect() {
    if (socket?.readyState === 1) return Promise.resolve(socket)
    return opening ??= open().catch(async (e) => {
      // The kept conversation is gone; begin again rather than fail the person's message.
      if (e?.code === 'ended') { resume = null; lastTurn = 0; return open() }
      throw e
    }).finally(() => { opening = null })
  }

  async function open() {
    const auth = resume ? { resume } : await token()
    const at = new URL(auth.ws ?? info.path ?? '/ws', base)
    if (auth.ws) info.path = auth.ws
    at.protocol = at.protocol === 'https:' || at.protocol === 'wss:' ? 'wss:' : 'ws:'
    const ws = new WebSocketImpl(at.href)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { ws.close(); reject(fail('upstream_error')) }, helloMs)
      let ready = false
      ws.onopen = () => ws.send(JSON.stringify(resume ? { type: 'hello', resume, greeted } : { type: 'hello', token: auth.token, greeted }))
      ws.onerror = () => {}
      ws.onmessage = ({ data }) => {
        let m
        try { m = JSON.parse(data) } catch { return }
        if (m.event) return onEvent(m)
        if (m.type === 'ready') {
          ready = true
          clearTimeout(timer)
          resume = m.resume; lastTurn = Math.max(lastTurn, m.turn ?? 0)
          Object.assign(info, { limits: m.limits, greeting: m.greeting })
          socket = ws
          resolve(ws)
        } else if (m.type === 'error' && !ready) { clearTimeout(timer); reject(fail(m.code === 'ended' ? 'ended' : 'unavailable')) }
        else onMessage(m)
      }
      ws.onclose = ({ code }) => {
        clearTimeout(timer)
        if (socket === ws) socket = null
        if (HELLO.has(code)) { resume = null; lastTurn = 0 }
        reject(fail('upstream_error'))
        if (job?.ws === ws) end(job, code === 4010 ? fail('rate_limited') : fail('upstream_error'))
      }
    })
  }

  function onEvent({ event, payload }) {
    // thinking_* and session.* are the page's own to send. The classifier's answer is not.
    if (event !== 'performance.update' || !direct) return
    direct.resolve({ preset: payload.preset, intensity: payload.intensity })
  }

  function onMessage(m) {
    if (m.type === 'error') {
      // Any error naming this turn ends it, whatever its code: no `done` will follow.
      if (job && (m.turn === job.turn || (m.turn === undefined && m.code !== 'message'))) {
        end(job, fail({ rate: 'rate_limited', message: 'too_long' }[m.code] ?? 'upstream_error'))
      }
      return
    }
    if (!job || m.turn !== job.turn) return
    if (m.type === 'delta') { job.text += m.text; job.onText({ text: job.text, delta: m.text }) }
    if (m.type === 'done') {
      const code = { refusal: 'refused', error: 'upstream_error', limit: 'rate_limited' }[m.stop]
      end(job, code && fail(code, { say: m.say }))
    }
  }

  function end(j, failure) {
    if (job === j) job = null
    j.off()
    failure ? j.reject(failure) : j.resolve(j.text)
  }

  async function think({ text, signal, onText }) {
    asked = null
    let ws
    try { ws = await connect() } catch (e) { throw { ...e, code: e?.code ?? 'upstream_error' } }
    if (signal.aborted) throw fail('cancelled')
    const turn = asked = ++lastTurn
    let resolveDirection
    direct = { turn, promise: new Promise((r) => { resolveDirection = r }) }
    direct.resolve = resolveDirection
    return new Promise((resolve, reject) => {
      // Stop listening at once; the server hears of it from interrupted(), a fade later,
      // when it is known how much was really heard.
      const onAbort = () => end(j, fail('cancelled'))
      const j = job = { ws, turn, text: '', onText, resolve, reject, off: () => signal.removeEventListener('abort', onAbort) }
      signal.addEventListener('abort', onAbort)
      ws.send(JSON.stringify({ type: 'user', turn, text }))
    })
  }

  think.interrupted = ({ heard }) => {
    if (asked && socket?.readyState === 1) socket.send(JSON.stringify({ type: 'interrupt', turn: asked, heard }))
  }

  return {
    kind: 'server', label: 'Claude', info, think,
    classify: ({ signal }) => new Promise((resolve) => {
      signal.addEventListener('abort', () => resolve(null), { once: true })
      direct?.promise.then(resolve)
    }),
    connect,
    end() { if (socket?.readyState === 1) { socket.send(JSON.stringify({ type: 'end' })); socket.close(1000) } },
  }
}
