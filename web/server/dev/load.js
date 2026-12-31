// `node dev/load.js [conversations] [seconds] [direct]`: that many people talking at once, against the
// stand-in for Claude. Server, stand-in and callers are three processes, so the numbers are
// the server's own. Every piece of text carries the time it left the stand-in, so the delay
// reported is everything between Claude's socket and the caller's. `direct` leaves the server
// out, to show how much of the delay is just this machine being busy.
import { fork } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { WebSocket } from 'ws'
import { loadConfig } from '../config.js'

const me = fileURLToPath(import.meta.url)
const clock = () => performance.timeOrigin + performance.now()
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const [role] = process.argv.slice(2)

if (role === 'claude') {
  const { createFakeAnthropic } = await import('./fake-anthropic.js')
  const fake = createFakeAnthropic({ firstMs: 650, tokenMs: 30, piece: 14, moodMs: 800, stamp: true })
  process.send(await fake.listen())
} else if (role === 'server') {
  const { createAmanda } = await import('../index.js')
  const config = loadConfig({ PORT: '0', HOST: '127.0.0.1', ALLOWED_ORIGINS: '*', DAILY_USD: '1000', IP_DAILY_USD: '1000', IP_SESSIONS: '5000', IP_SESSIONS_PER_HOUR: '50000', MAX_SESSIONS: '5000' })
  const amanda = createAmanda({ config, claudeURL: process.argv[3], secrets: { ANTHROPIC_API_KEY: 'x' }, log: () => {} })
  const port = await amanda.listen()
  process.on('message', () => process.send({ rss: process.memoryUsage().rss, heap: process.memoryUsage().heapUsed, cpu: process.cpuUsage() }))
  process.send(port)
} else {
  const people = Number(process.argv[2] ?? 200)
  const seconds = Number(process.argv[3] ?? 30)
  const start = (...args) => { const p = fork(me, args); return new Promise(resolve => p.once('message', first => resolve([p, first]))) }
  const [claude, url] = await start('claude')
  const [server, port] = await start('server', url)
  const ask = () => new Promise(resolve => { server.once('message', resolve); server.send('?') })
  const mb = n => (n / 1e6).toFixed(0)

  const delays = []
  let turns = 0
  let failed = 0
  let stop = false
  async function person() {
    const { token } = await (await fetch(`http://127.0.0.1:${port}/api/session`, { method: 'POST', headers: { origin: 'http://load' } })).json()
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: 'http://load' })
    let settle
    ws.on('message', raw => {
      const at = clock()
      const m = JSON.parse(raw)
      if (m.type === 'delta') for (const sent of m.text.trim().split(' ')) delays.push(at - Number(sent))
      if (m.type === 'ready' || m.type === 'done') { if (m.stop && m.stop !== 'end') failed += 1; settle?.() }
    })
    ws.on('close', () => { if (!stop) failed += 1; settle?.() })
    const answer = () => new Promise(resolve => { settle = resolve })
    await new Promise(resolve => ws.once('open', resolve))
    ws.send(JSON.stringify({ type: 'hello', token }))
    await answer()
    for (let turn = 1; !stop; turn++) {
      await sleep(500 + Math.random() * 2500)
      if (stop) break
      ws.send(JSON.stringify({ type: 'user', turn, text: `And what about number ${turn}, then?` }))
      await answer()
      turns += 1
    }
    ws.close()
  }

  async function directly() {
    while (!stop) {
      await sleep(500 + Math.random() * 2500)
      const res = await fetch(`${url}/v1/messages`, {
        method: 'POST', headers: { 'x-api-key': 'x' },
        body: JSON.stringify({ model: 'claude-sonnet-5', max_tokens: 9, stream: true, messages: [{ role: 'user', content: 'Hi' }] }),
      })
      for await (const chunk of res.body) {
        const at = clock()
        for (const [, sent] of Buffer.from(chunk).toString().matchAll(/"text":"(\d+\.\d+) "/g)) delays.push(at - Number(sent))
      }
      turns += 1
    }
  }

  const idle = await ask()
  const all = Array.from({ length: people }, process.argv[4] === 'direct' ? directly : person)
  let peak = 0
  let heap = 0
  const began = clock()
  while (clock() - began < seconds * 1000) { await sleep(1000); const m = await ask(); peak = Math.max(peak, m.rss); heap = Math.max(heap, m.heap) }
  const end = await ask()
  stop = true
  await Promise.all(all)
  delays.sort((a, b) => a - b)
  const p = q => `${delays[Math.floor(delays.length * q)].toFixed(2)} ms`
  console.log(`${people} conversations, ${seconds} s: ${turns} turns, ${failed} failed, ${delays.length} pieces of text`)
  console.log(`added delay per piece: p50 ${p(0.5)}, p95 ${p(0.95)}, p99 ${p(0.99)}, worst ${p(0.99999)}`)
  console.log(`memory: ${mb(idle.rss)} MB idle, ${mb(peak)} MB peak (heap ${mb(heap)} MB); CPU ${((end.cpu.user + end.cpu.system - idle.cpu.user - idle.cpu.system) / 1e4 / seconds).toFixed(0)}% of one core`)
  claude.kill(); server.kill()
}
