// The service: HTTP for the page and the tokens, WebSocket for the conversation.
import { timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import { WebSocketServer } from 'ws'
import { createClaude } from './claude.js'
import { loadConfig } from './config.js'
import { Ledger, Visitors, clientAddress } from './limits.js'
import { originPolicy } from './origins.js'
import { Session } from './session.js'
import { createStatic } from './static.js'
import { newId, tokenSigner } from './tokens.js'

const WS_PATH = '/ws'

export function createAmanda({ config, secrets = {}, claudeURL, log = line => console.log(JSON.stringify(line)), now = Date.now }) {
  const warn = what => log({ t: 'warning', what })
  const origins = originPolicy(config, warn)
  const tokens = tokenSigner(secrets.TOKEN_SECRET, now)
  const ledger = new Ledger({ dailyUsd: config.dailyUsd, file: config.stateFile, now, log })
  const visitors = new Visitors({ ...config, now })
  const claude = secrets.ANTHROPIC_API_KEY
    ? createClaude({ config, apiKey: secrets.ANTHROPIC_API_KEY, ledger, log, baseURL: claudeURL, now }) : null
  const serve = createStatic(config.staticDir, { frameAncestors: origins.frameAncestors })

  const sessions = new Map()
  const usedTokens = new Map() // id -> when it may be forgotten
  const sockets = new Set()
  let closing = false

  if (!claude) warn('ANTHROPIC_API_KEY is not set: the page is served, conversations are refused')
  if (!config.stateFile) warn('STATE_FILE is not set: the daily cap starts again from zero whenever this process restarts')
  if (origins.any) warn('ALLOWED_ORIGINS is *: any website can hold conversations at your expense, up to the daily cap')

  /** Why no new conversation can start, or null. */
  function refusal() {
    if (closing || !claude || claude.broken) return ['unavailable', 503, 60]
    // Less than a cent or so left is not worth opening a conversation for.
    if (ledger.unspent <= Math.min(0.02, config.dailyUsd / 2)) return ['resting', 503, ledger.secondsToReset]
    if (sessions.size >= config.maxSessions) return ['busy', 503, 60]
    return null
  }

  const MESSAGES = {
    origin: 'This website may not use Amanda.', rate: 'Too many conversations from this address.', busy: 'Every place is taken.',
    resting: "Today's budget is spent.", unavailable: 'Not available right now.',
  }

  function json(res, status, body, headers = {}) {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers })
    res.end(JSON.stringify(body))
  }

  function mint(req, res) {
    const { origin, host } = req.headers
    const allowed = origins.allows(origin, host)
    const cors = { vary: 'origin', ...(allowed && { 'access-control-allow-origin': origin }) }
    const refuse = (code, status, retryAfterS) =>
      json(res, status, { error: { code, message: MESSAGES[code], ...(retryAfterS && { retryAfterS }) } }, { ...cors, ...(retryAfterS && { 'retry-after': retryAfterS }) })
    if (!allowed) return refuse('origin', 403)
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { ...cors, 'access-control-allow-methods': 'POST', 'access-control-max-age': '86400' })
      return res.end()
    }
    if (req.method !== 'POST') return json(res, 405, { error: { code: 'method', message: 'Use POST.' } }, { allow: 'POST' })
    const no = refusal()
    if (no) return refuse(...no)
    const visitor = visitors.key(clientAddress(req, config))
    const wait = visitors.start(visitor)
    if (wait) return refuse('rate', 429, wait)
    if (!visitors.affords(visitor, 0.001)) return refuse('rate', 429, ledger.secondsToReset)
    json(res, 200, { token: tokens.sign('start', { i: newId('t'), o: origin }, config.tokenS), expiresInS: config.tokenS, ws: WS_PATH }, cors)
  }

  function isAdmin(req) {
    const given = Buffer.from(/^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1] ?? '')
    const wanted = Buffer.from(secrets.ADMIN_TOKEN ?? '')
    return wanted.length >= 16 && given.length === wanted.length && timingSafeEqual(given, wanted)
  }

  const http = createServer({ requestTimeout: 15_000, headersTimeout: 10_000, maxHeaderSize: 16_384 }, (req, res) => {
    // Not `new URL`: it throws on some request lines, and a throw here ends the process.
    const pathname = req.url.split('?')[0]
    if (pathname === '/api/session') return mint(req, res)
    if (pathname === '/health') {
      const no = refusal()
      return json(res, 200, { ok: true, accepting: !no, ...(no && { why: no[0] }) }, { 'access-control-allow-origin': '*' })
    }
    if (pathname === '/api/stats' && isAdmin(req)) {
      return json(res, 200, {
        sessions: sessions.size, sockets: sockets.size, day: ledger.day, spentUsd: ledger.spent, heldUsd: ledger.held, capUsd: ledger.cap,
        calls: ledger.calls, capSurvivesRestart: ledger.durable, rssMb: Math.round(process.memoryUsage().rss / 1e6),
      })
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: { code: 'method', message: 'Use GET.' } })
    serve(req, res).catch(() => res.destroy())
  })
  http.on('clientError', (_error, socket) => socket.destroy())

  // --------------------------------------------------------------- //

  // No compression: messages are tiny, and a compressor per socket costs far more memory.
  const wss = new WebSocketServer({ noServer: true, maxPayload: config.frameBytes, perMessageDeflate: false })

  http.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy())
    const refuse = (status, text) => socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`)
    if (req.url.split('?')[0] !== WS_PATH) return refuse(404, 'Not Found')
    if (!origins.allows(req.headers.origin, req.headers.host)) return refuse(403, 'Forbidden')
    const visitor = visitors.key(clientAddress(req, config))
    // Sockets cost something before they have shown a token, so they are counted too.
    if (closing || sockets.size >= config.maxSessions + 50) return refuse(503, 'Busy')
    if (visitors.get(visitor).sockets >= config.ipSessions * 2) return refuse(429, 'Too Many Requests')
    wss.handleUpgrade(req, socket, head, ws => accept(ws, visitor, req.headers.origin))
  })

  function accept(ws, visitor, origin) {
    const entry = visitors.get(visitor)
    entry.sockets += 1
    const peer = { ws, alive: true, pingAt: now(), helloBy: now() + config.helloMs }
    sockets.add(peer)
    let session = null
    let bad = 0
    let frames = 0
    let framesSince = now()

    const link = {
      send(message) {
        if (ws.readyState !== ws.OPEN) return
        // Dropping single messages would leave her half-way through something, so a client
        // that cannot keep up is dropped whole, and resumes from a known state.
        if (ws.bufferedAmount > config.bufferBytes) return drop(4011, 'not keeping up')
        ws.send(JSON.stringify(message))
      },
      close: (code, reason) => drop(code, reason),
    }
    function drop(code, reason) {
      if (ws.readyState !== ws.OPEN) return
      ws.close(code, reason)
      // Now, not when the close completes: a client that is not reading may never answer it.
      session?.detach(link)
      setTimeout(() => ws.terminate(), 2000).unref()
    }
    function fail(code, message, fatal = 0, turn) {
      link.send({ type: 'error', code, message, fatal: Boolean(fatal), ...(turn !== undefined && { turn }) })
      if (fatal) drop(fatal, code)
      else if (code === 'message' && ++bad >= config.badMessages) drop(4002, 'too many bad messages')
    }

    function hello(message) {
      if (message.resume !== undefined) {
        const claims = tokens.verify('resume', message.resume)
        const found = claims && sessions.get(claims.i)
        if (!found) return fail('ended', 'That conversation is over. Get a new token.', 4001)
        session = found
      } else {
        const claims = tokens.verify('start', message.token)
        if (!claims || claims.o !== origin || usedTokens.has(claims.i)) return fail('hello', 'Bad or used token. Get a new one.', 4001)
        usedTokens.set(claims.i, claims.x * 1000)
        const no = refusal()
        if (no) return fail(no[0], MESSAGES[no[0]], 4010)
        session = new Session({
          config, claude, visitors, visitor, greeted: message.greeted === true, log, now,
          onEnd: ended => { sessions.delete(ended.id); entry.live -= 1 },
        })
        sessions.set(session.id, session)
        entry.live += 1
      }
      peer.helloBy = null
      session.attach(link, { resume: tokens.sign('resume', { i: session.id }, config.sessionMinutes * 60 + 3600) })
    }

    ws.on('message', (data, binary) => {
      if (now() - framesSince > 10_000) { frames = 0; framesSince = now() }
      if (++frames > config.framesPer10s) return drop(4002, 'too many messages')
      let message = null
      if (!binary) try { message = JSON.parse(data) } catch { /* below */ }
      if (typeof message !== 'object' || message === null || Array.isArray(message)) return fail('message', 'Expected one JSON object per text frame.')
      if (!session) return message.type === 'hello' ? hello(message) : fail('hello', 'Say hello first.', 4001)
      if (session.link !== link) return // replaced or ended; the close is on its way

      const { type, turn } = message
      const numbered = Number.isSafeInteger(turn) && turn > 0
      if (type === 'user') {
        const text = typeof message.text === 'string' ? clean(message.text) : ''
        if (!numbered || !text) return fail('message', '`user` needs `turn` (a positive integer) and `text`.', 0, numbered ? turn : undefined)
        if (text.length > config.textChars) return fail('message', `At most ${config.textChars} characters.`, 0, turn)
        const code = session.user(turn, text)
        if (code) fail(code, code === 'rate' ? 'Too fast.' : 'Wrong turn number, or a reply is still coming.', 0, turn)
      } else if (type === 'interrupt') {
        if (!numbered || typeof message.heard !== 'string') return fail('message', '`interrupt` needs `turn` and `heard`.')
        session.interrupt(turn, message.heard)
      } else if (type === 'end') session.end('user_left')
      // Any other type is from a newer client, and ignored.
    })
    ws.on('pong', () => { peer.alive = true })
    ws.on('error', () => {}) // always followed by close; an oversized frame lands here as 1009
    ws.on('close', () => {
      sockets.delete(peer)
      entry.sockets -= 1
      session?.detach(link)
    })
    peer.late = () => fail('hello', 'No hello in time.', 4001)
  }

  // One timer for everything that waits, however many conversations there are.
  const sweeper = setInterval(() => {
    const at = now()
    for (const session of sessions.values()) session.sweep()
    for (const peer of sockets) {
      if (peer.helloBy !== null && at > peer.helloBy) { peer.helloBy = null; peer.late() }
      if (at - peer.pingAt < config.pingMs) continue
      if (!peer.alive) { peer.ws.terminate(); continue }
      Object.assign(peer, { alive: false, pingAt: at })
      if (peer.ws.readyState === peer.ws.OPEN) peer.ws.ping()
    }
    for (const [id, until] of usedTokens) if (at > until) usedTokens.delete(id)
    visitors.prune()
  }, config.sweepMs)
  sweeper.unref()

  return {
    http, ledger, sessions, sockets,
    listen: () => new Promise((resolve, reject) => http.once('error', reject).listen(config.port, config.host, () => resolve(http.address().port))),
    async close() {
      closing = true
      clearInterval(sweeper)
      for (const session of [...sessions.values()]) session.end('shutdown', 1001)
      for (const { ws } of sockets) ws.close(1001)
      const closed = new Promise(resolve => http.close(resolve))
      setTimeout(() => { for (const { ws } of sockets) ws.terminate(); http.closeAllConnections() }, 500).unref()
      await closed
      await ledger.save()
    },
  }
}

/** Control characters out, ends trimmed. Line breaks and tabs become spaces: it was speech. */
const clean = text => text.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').trim()

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { ANTHROPIC_API_KEY, TOKEN_SECRET, ADMIN_TOKEN } = process.env
  const amanda = createAmanda({ config: loadConfig(), secrets: { ANTHROPIC_API_KEY, TOKEN_SECRET, ADMIN_TOKEN } })
  const port = await amanda.listen()
  console.log(JSON.stringify({ t: 'listening', port }))
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => amanda.close().then(() => process.exit(0)))
}
