import { mkdtemp, writeFile, mkdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createFakeAnthropic } from '../../server/dev/fake-anthropic.js'
import { loadConfig } from '../../server/config.js'

// `ws` is installed beside the server, not in web/. Node's own WebSocket cannot set Origin.
export const { WebSocket } = createRequire(new URL('../../server/index.js', import.meta.url))('ws')

export const SITE = 'https://site.example'
export const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

export async function until(check, ms = 2000, what = 'condition') {
  const end = Date.now() + ms
  for (;;) {
    const value = await check()
    if (value) return value
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`)
    await wait(5)
  }
}

export async function site(files) {
  const root = await mkdtemp(path.join(tmpdir(), 'amanda-'))
  for (const [name, body] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, name)), { recursive: true })
    await writeFile(path.join(root, name), body)
  }
  return root
}

/** The whole server against the fake, stopped when the test ends. */
export async function start(t, { fake: fakeOptions, env = {}, fixed = {}, key = 'test-key', admin, secret } = {}) {
  const { createAmanda } = await import('../../server/index.js')
  const fake = createFakeAnthropic(fakeOptions)
  const claudeURL = await fake.listen()
  const logs = []
  const config = {
    ...loadConfig({ PORT: '0', HOST: '127.0.0.1', ALLOWED_ORIGINS: SITE, STATIC_DIR: '/nonexistent', DAILY_USD: '100', IP_DAILY_USD: '100', SESSION_USD: '100', ...env }, w => logs.push(w)),
    sweepMs: 20, ...fixed,
  }
  const amanda = createAmanda({ config, claudeURL, secrets: { ANTHROPIC_API_KEY: key, ADMIN_TOKEN: admin, TOKEN_SECRET: secret }, log: line => logs.push(line) })
  const port = await amanda.listen()
  const base = `http://127.0.0.1:${port}`
  t.after(async () => { await amanda.close(); await fake.close() })
  const mint = (origin = SITE, headers = {}) => fetch(`${base}/api/session`, { method: 'POST', headers: { ...(origin && { origin }), ...headers } })
  const open = (origin = SITE, options = {}) => client(`ws://127.0.0.1:${port}/ws`, origin, options)
  async function talk({ greeted = false } = {}) {
    const { token } = await (await mint()).json()
    const c = await open()
    c.send({ type: 'hello', token, greeted })
    c.ready = await c.next(m => m.type === 'ready')
    return c
  }
  return { amanda, fake, logs, base, port, mint, open, talk, config, turns: () => logs.filter(l => l.t === 'turn') }
}

export async function client(url, origin, options = {}) {
  const ws = new WebSocket(url, { ...options, ...(origin && { origin }) })
  const c = {
    ws, all: [], seen: 0, closed: null,
    send: message => ws.send(typeof message === 'string' ? message : JSON.stringify(message)),
    say: (turn, text) => c.send({ type: 'user', turn, text }),
    /** The next message, from where the last call stopped, that passes. */
    next: (test, ms = 3000) => until(() => {
      while (c.seen < c.all.length) { const m = c.all[c.seen++]; if (test(m)) return m }
      return null
    }, ms, `a message in ${JSON.stringify(c.all.slice(-4))}`),
    done: turn => c.next(m => m.type === 'done' && m.turn === turn),
    text: turn => c.all.filter(m => m.type === 'delta' && m.turn === turn).map(m => m.text).join(''),
    events: () => c.all.filter(m => m.event).map(m => m.event),
    close: () => until(() => c.closed, 3000, 'close'),
  }
  ws.on('message', data => c.all.push(JSON.parse(data)))
  ws.on('close', (code, reason) => { c.closed = { code, reason: String(reason) } })
  await new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject) })
  ws.on('error', () => {})
  return c
}
