// The real thing in headless Chromium: node test/voice-browser.mjs [--slow=4]   (not part of npm test: it loads the model)
// Prints download, build and speaking speed, time to first sound, and checks position(), stop() and the greeting.
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'), arg = (n) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split('=')[1]
const js = (await build({ stdin: { contents: "export * from './src/voice/index.js'", resolveDir: root }, bundle: true, format: 'esm', write: false })).outputFiles[0].text
const T = { '.json': 'application/json', '.js': 'text/javascript', '.mp3': 'audio/mpeg' }
const server = createServer(async (q, r) => {
  const u = q.url.split('?')[0]
  if (u === '/') return r.writeHead(200, { 'content-type': 'text/html' }).end('<button id=b style="width:200px;height:80px">go</button>')
  if (u === '/voice.js') return r.writeHead(200, { 'content-type': 'text/javascript' }).end(js)
  try { const b = await readFile(join(root, u)); r.writeHead(200, { 'content-type': T[extname(u)] ?? 'application/octet-stream' }).end(b) } catch { r.writeHead(404).end() }
}).listen(0)
const browser = await chromium.launch(), page = await browser.newPage(); let bad = 0
const check = (name, ok, more = '') => { console.log(ok ? 'ok  ' : 'FAIL', name, more); if (!ok) bad++ }
page.on('pageerror', (e) => check('page error', false, e.message)); page.on('console', (m) => m.type() === 'error' && console.log('  console:', m.text().slice(0, 300)))
await page.goto(`http://127.0.0.1:${server.address().port}/`)
if (arg('slow')) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: +arg('slow') })

await page.evaluate(async () => {
  const { createVoice } = await import('/voice.js'); const t0 = performance.now(), L = window.L = [], v = window.v = await createVoice({ patienceMs: 120000, prefer: ['device', 'silent'] }); window.openMs = performance.now() - t0
  for (const e of ['start', 'end', 'error', 'kind']) v.on(e, (d) => L.push({ e, t: performance.now(), id: d.id, kind: d.kind, ms: d.durationMs, exact: d.track?.exact, words: d.track?.words?.length, message: d.message, why: d.voice }))
  window.tap = 0; b.onclick = () => { window.tap = performance.now(); v.say({ id: 'hello', text: v.greetings[0].text }) }
})
const until = (f, ms = 120000) => page.waitForFunction(f, null, { timeout: ms, polling: 20 })
await page.click('#b'); await until(() => L.find((x) => x.id === 'hello' && x.e === 'start'), 5000)
const g = await page.evaluate(() => ({ openMs, first: L.find((x) => x.e === 'start').t - tap, text: v.greetings.map((x) => x.text) }))
check('greeting heard soon after the tap', g.first < 400, `${g.first.toFixed(0)} ms after the tap; greetings ready in ${g.openMs.toFixed(0)} ms`)

// position() against the clock while she says hello
const run = await page.evaluate(async () => { const a = []; const t0 = performance.now(); while (performance.now() - t0 < 1500) { const p = v.position(); if (p) a.push([performance.now(), p.ms]); await new Promise((r) => requestAnimationFrame(r)) } return a })
const slope = (run.at(-1)[1] - run[0][1]) / (run.at(-1)[0] - run[0][0]), jump = Math.max(...run.slice(1).map((r, i) => Math.abs((r[1] - run[i][1]) - (r[0] - run[i][0]))))
check('position moves with real time', Math.abs(slope - 1) < .03 && run.every((r, i) => !i || r[1] >= run[i - 1][1]), `slope ${slope.toFixed(3)}, largest step off ${jump.toFixed(1)} ms`)

await until(() => v.status.voices[0].state !== 'loading' && v.status.voices[0].state !== 'idle')
const st = await page.evaluate(() => v.status.voices[0]); check('device voice ready', st.state === 'ready', JSON.stringify(st))
await until(() => !v.speaking)
const one = await page.evaluate(async () => { const n = L.length, t0 = performance.now(), tracks = {}; const off = v.on('start', (d) => { tracks[d.id] = d }); const text = ["That's a lovely question.", 'Let me think about it for a moment, because there is more than one answer.']
  await Promise.all(text.map((t, k) => v.say({ id: 'q' + k, text: t }).done)); off(); const ev = L.slice(n)
  return { first: ev[0].t - t0, gap: ev.find((x) => x.id === 'q1' && x.e === 'start').t - ev.find((x) => x.id === 'q0' && x.e === 'end').t, exact: Object.values(tracks).every((d) => d.track.exact), heapMB: v.status.voices[0].heapMB, words: ev.map((x) => x.words), rtf: v.status.voices[0].rtf, alignMs: v.status.voices[0].alignMs, phones: tracks.q0.track.phones.map((p) => [p.p, Math.round(p.t0), Math.round(p.t1)]), jaw: Math.max(...Array.from({ length: 40 }, (_, i) => tracks.q0.track.sample(i * 40).jawOpen ?? 0)) } })
check('two phrases back to back, exact', one.exact && Math.abs(one.gap) < 60, `first sound ${one.first.toFixed(0)} ms after say(), gap ${one.gap.toFixed(0)} ms, ${one.rtf.toFixed(2)} s per second of speech, align ${one.alignMs.toFixed(0)} ms, jaw peak ${one.jaw.toFixed(2)}, wasm heap ${one.heapMB} MB`)
console.log('    ', one.phones.map((p) => p.join(':')).join(' '))
const cut = await page.evaluate(async () => { v.say({ id: 'long', text: 'Well, the garden was quiet, and the last of the light had just gone from the kitchen window.' }); while (v.position()?.id !== 'long' || v.position().ms < 1800) await new Promise((r) => setTimeout(r, 5)); const t = performance.now(), at = v.position().ms, r = await v.stop({ fadeMs: 80 }); return { ...r, at, took: performance.now() - t, after: v.position() } })
check('stopped in a fade, keeps only heard words', cut.heardText.length > 5 && cut.heardText.length < 80 && cut.took < 160 && cut.after === null, `"${cut.heardText}" at ${cut.at.toFixed(0)} ms, silent after ${cut.took.toFixed(0)} ms`)
const quick = await page.evaluate(async () => { const o = {}; let n = 0; await new Promise((r) => setTimeout(r, 4000)); // let the cancelled piece finish
  for (const t of ['Honestly, I would leave it until the morning.', "That's a lovely question. Let me think.", 'Most people start with something simple because it is quicker to make.', 'I would rather hear about your day first.']) {
  const id = 'f' + n++, t1 = performance.now(); let gap = 0, was = 0; v.say({ id, text: t }); while (!L.find((x) => x.id === id && x.e === 'end')) { const p = v.position(), now = performance.now(); if (p?.id === id) { if (p.ms === was) gap += now - (window.lastT ?? now); was = p.ms } window.lastT = now; await new Promise((r) => setTimeout(r, 4)) }
  o[t.slice(0, 26)] = [Math.round(L.find((x) => x.id === id && x.e === 'start').t - t1), Math.round(gap)]; await v.stop(); await new Promise((r) => setTimeout(r, 1500)) } return o })
check('first sound of a reply', Object.values(quick).every((x) => x[0] < 4000), '[ms to first sound, ms held between pieces] ' + JSON.stringify(quick))
const again = await page.evaluate(async () => { // she is interrupted while a long line is still being made, and must answer at once
  v.say({ id: 'l2', text: 'Honestly, I would leave it until the morning and look at it again when you are rested, because most things that seem impossible at midnight turn out to be rather small.' }); while (v.position()?.id !== 'l2' || v.position().ms < 300) await new Promise((r) => setTimeout(r, 5))
  await v.stop(); const t = performance.now(); v.say({ id: 'a2', text: 'Of course, go ahead.' }); while (!L.find((x) => x.id === 'a2' && x.e === 'start')) await new Promise((r) => setTimeout(r, 5)); const ms = performance.now() - t; await v.stop(); return ms })
check('answers after an interruption', again < 6000, `${again.toFixed(0)} ms from say() to sound, with a cancelled piece still in the model`)
{ const e = await page.evaluate(() => L.filter((x) => x.e === 'error')); check('no errors', !e.length, JSON.stringify(e)) }

// When the voice cannot arrive, or is slow to, the next one speaks and nothing hangs.
const missing = await page.evaluate(async () => { const { createVoice } = await import('/voice.js'), v = await createVoice({ assetBase: 'nowhere/', prefer: ['device', 'silent'] }), by = []; v.on('start', (d) => by.push(d.kind)); await v.say({ text: 'Still here.' }).done; const r = { by, kind: v.kind, greetings: v.greetings.length }; v.dispose(); return r })
check('no files: falls to the next voice', missing.by[0] === 'silent' && missing.kind === 'silent' && !missing.greetings, JSON.stringify(missing))
await page.route('**/amanda-voice.*.0.bin', async (r) => { await new Promise((y) => setTimeout(y, 2500)); await r.continue() })
const slow = await page.evaluate(async () => { const { createVoice } = await import('/voice.js'), v = await createVoice({ patienceMs: 600, prefer: ['device', 'silent'] }), by = [], t = performance.now(); let first; v.on('start', (d) => { first ??= performance.now() - t; by.push(d.kind) }); await v.say({ text: 'One.' }).done; while (v.status.voices[0].state === 'loading') await new Promise((r) => setTimeout(r, 50)); await v.say({ text: 'Two.' }).done; v.dispose(); return { by, first } })
check('slow line: a stand-in answers, then her own voice takes over', slow.by.join() === 'silent,device' && slow.first < 1000, JSON.stringify(slow))
await browser.close(); server.close(); process.exit(bad ? 1 : 0)
