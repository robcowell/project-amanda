// `node dev/cost.js`: what ten minutes of talk costs, by playing a conversation through the
// real server and adding up the usage the stand-in reports. Lengths are typical of speech: a
// 14-word turn from the person, about 28 words back, and 20 seconds for the pair, so 30 turns.
// The stand-in counts 3.3 characters to a token and caches by the published rules. Thinking at
// low effort is the big unknown until there is a key, so it is shown both ways.
import { WebSocket } from 'ws'
import { createFakeAnthropic } from './fake-anthropic.js'
import { loadConfig } from '../config.js'
import { createAmanda } from '../index.js'

const TURNS = 30
const MINUTES = 10

async function chat(MODEL, CLASSIFIER_MODEL, thinkTokens) {
  const fake = createFakeAnthropic({ piece: 60, thinkTokens })
  const lines = []
  const amanda = createAmanda({
    config: loadConfig({ PORT: '0', HOST: '127.0.0.1', ALLOWED_ORIGINS: '*', MODEL, CLASSIFIER_MODEL, TURNS_PER_MINUTE: '1000', SESSION_USD: '9' }),
    claudeURL: await fake.listen(), secrets: { ANTHROPIC_API_KEY: 'x' }, log: line => lines.push(line),
  })
  const port = await amanda.listen()
  const { token } = await (await fetch(`http://127.0.0.1:${port}/api/session`, { method: 'POST', headers: { origin: 'http://x' } })).json()
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: 'http://x' })
  // A turn is over when both the reply and the mood are in; they come in either order.
  let settle
  let due = 1
  ws.on('message', raw => { const m = JSON.parse(raw); if ((m.type === 'ready' || m.type === 'done' || m.event === 'performance.update') && --due === 0) settle() })
  const answer = () => new Promise(resolve => { settle = resolve })
  await new Promise(resolve => ws.once('open', resolve))
  ws.send(JSON.stringify({ type: 'hello', token, greeted: true }))
  await answer()
  for (let turn = 1; turn <= TURNS; turn++) {
    due = 2
    ws.send(JSON.stringify({ type: 'user', turn, text: `I was wondering about that too, number ${turn}, what do you make of it?` }))
    await answer()
  }
  ws.close()
  await amanda.close(); await fake.close()
  const replies = lines.filter(l => l.t === 'turn')
  const sum = key => replies.reduce((n, l) => n + (l[key] ?? 0), 0)
  const words = sum('usd')
  const row = { MODEL, thinkTokens, input: sum('in'), written: sum('cache_write'), read: sum('cache_read'), output: sum('out'), firstCached: replies.findIndex(l => l.cache_read) + 1 || '-' }
  return { ...row, 'reply $': words.toFixed(4), 'mood $': (amanda.ledger.spent - words).toFixed(4), '$ / 10 min': amanda.ledger.spent.toFixed(4), '$ / min': (amanda.ledger.spent / MINUTES).toFixed(5) }
}

const quiet = console.warn
console.warn = () => {}
const rows = []
for (const model of ['claude-sonnet-5', 'claude-sonnet-5-6', 'claude-opus-5-6']) for (const think of [0, 150]) rows.push(await chat(model, 'claude-haiku-5-5', think))
rows.push(await chat('claude-sonnet-5', 'claude-haiku-4-5', 0))
console.warn = quiet
console.table(rows)
