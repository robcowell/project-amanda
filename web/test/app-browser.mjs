// The trial page in a real browser, against a fake claude.ai. Not part of `node --test`:
//   node tools/build.mjs && flock /tmp/amanda-gl.lock node test/app-browser.mjs --run [scenario...]
// Pictures land in web/work/app/.
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { execFileSync, execSync, spawn } from 'node:child_process'
import { gzipSync } from 'node:zlib'
import { extname, join, resolve } from 'node:path'
import assert from 'node:assert/strict'

if (!process.argv.includes('--run')) process.exit(0)
const only = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const root = resolve(import.meta.dirname, '..')
const dist = join(root, process.env.DIST ?? 'dist'), shots = join(root, 'work/app', process.env.STUB ? 'placeholder-face' : '')
mkdirSync(shots, { recursive: true })
const { chromium } = createRequire(join(execSync('npm root -g').toString().trim(), 'x.js'))('playwright')

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.wav': 'audio/wav' }
let trialPatch = {}, shopScript = '', asked = []
const http = createServer((req, res) => {
  const path = new URL(req.url, 'http://x').pathname
  if (path === '/host.html') return res.setHeader('content-type', 'text/html').end('<!doctype html><title>Host</title><body style="margin:0"><iframe allow="autoplay" sandbox="allow-scripts allow-same-origin allow-forms" style="border:0;width:100vw;height:100vh" src="/?test"></iframe>')
  if (path === '/shop.html') return res.setHeader('content-type', 'text/html').end(`<!doctype html><title>A shop</title><meta name=viewport content="width=device-width"><h1>A shop</h1><p>Words.</p><script async src="${shopScript}/embed.js" data-label="Talk to Amanda"></script>`)
  if (path.startsWith('/assets/voice/compare/')) asked.push(path)
  const file = join(dist, path === '/' ? 'index.html' : path)
  if (!file.startsWith(dist) || !existsSync(file)) return res.writeHead(404).end()
  let body = readFileSync(file)
  if (path === '/trial.json') body = JSON.stringify({ ...JSON.parse(body), ...trialPatch })
  if (/\.(html|js|json)$/.test(file)) { res.setHeader('content-encoding', 'gzip'); body = gzipSync(body) }   // as a real host does
  res.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream').end(body)
})
await new Promise((r) => http.listen(0, r))
let base = `http://127.0.0.1:${http.address().port}`

// As strict as the documented capability; opts come from each scenario.
function fakeClaude(opts) {
  const log = window.fakeLog = { samples: [], dictation: 0, gestureless: 0 }
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const cancelled = (s) => new Promise((_, no) => { if (s?.aborted) no({ code: 'cancelled' }); s?.addEventListener('abort', () => no({ code: 'cancelled' })) })
  const sample = async (input, o = {}) => {
    log.samples.push({ input: JSON.parse(JSON.stringify(input)), model: o.model, effort: o.effort, modelTier: o.modelTier, cache: o.cache })
    if (!Array.isArray(input) || input[0].role !== 'user' || input.at(-1).role !== 'user' || input.some((m) => !['user', 'assistant'].includes(m.role) || !m.content.trim())) throw { code: 'invalid_request' }
    const work = (async () => {
      await wait(opts.firstMs ?? 300)
      if (opts.error && !opts.partial) throw { code: opts.error, reason: opts.reason }
      const reply = opts.replies?.[(log.samples.length - 1) % opts.replies.length] ?? 'It cleared up around three. The light was lovely after that, and I think you would have liked it.'
      const parts = opts.whole ? [reply] : reply.match(/.{1,24}(\s|$)/g)
      let text = ''
      for (const delta of parts) {
        if (o.signal?.aborted) return
        text += delta; o.onText?.({ text, delta }); await wait(120)
        if (opts.partial && text.length > 40) throw { code: opts.error }
      }
      return { text, truncated: false, modelTierApplied: 'default', ...(opts.noModel ? {} : { modelApplied: o.model }) }
    })()
    return Promise.race([work, cancelled(o.signal)])
  }
  sample.json = async () => { await wait(400); return { preset: 'warm', intensity: 0.9 } }
  const on = {}
  let state = 'idle'
  const go = (s, reason) => { state = s; on.state?.({ state: s, reason }) }
  const dictation = {
    async start() {
      if (!navigator.userActivation.isActive || !window.inClick) { log.gestureless++; throw { code: 'no_gesture' } }
      log.dictation++; go('starting'); await wait(50); go('listening')
      await wait(200); on.partial?.({ text: 'what is' }); await wait(200); on.partial?.({ text: '' }); on.final?.({ text: 'what is the weather' })
    },
    async stop() { if (state === 'idle') return; go('finishing'); await wait(60); on.final?.({ text: ' like today' }); go('idle', 'stopped') },
    active: () => state !== 'idle',
    onPartial: (f) => { on.partial = f }, onFinal: (f) => { on.final = f }, onState: (f) => { on.state = f },
  }
  addEventListener('click', () => { window.inClick = true; Promise.resolve().then(() => queueMicrotask(() => { })); setTimeout(() => { window.inClick = false }, 0) }, true)
  window.claude = { use: async (n) => { await wait(opts.useMs ?? 20); return n === 'sample' && !opts.noSample ? sample : n === 'dictation' && opts.dictation ? dictation : null } }
}

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=document-user-activation-required'] })
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true }
const LAPTOP = { viewport: { width: 1440, height: 900 } }
let failures = 0

async function scenario(name, device, opts, run, path = '/?test') {
  if (only.length && !only.some((o) => name.includes(o))) return
  trialPatch = opts.trial ?? {}
  shopScript = opts.shopFrom ?? ''
  const context = await browser.newContext(device)
  const page = await context.newPage()
  const problems = [], outside = []
  page.on('pageerror', (e) => problems.push(String(e)))
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()) })
  page.on('request', (r) => { if (!r.url().startsWith(base) && !r.url().startsWith(opts.host ?? base) && !/^(data|blob):/.test(r.url())) outside.push(r.url()) })
  if (opts.claude !== false) await page.addInitScript(fakeClaude, opts)
  const t0 = Date.now()
  try {
    if (opts.mbps) {
      const cdp = await context.newCDPSession(page)
      await cdp.send('Network.enable')
      await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 60, downloadThroughput: opts.mbps * 125000, uploadThroughput: opts.mbps * 125000 })
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: opts.slower ?? 4 })
    }
    await page.goto((opts.host ?? base) + path)
    const app = opts.frame ? page.frames().find((f) => f.url().includes('?test')) ?? await page.waitForEvent('frameattached') : page
    const ready = () => app.waitForSelector('body[data-stage=ready]', { timeout: 60000 })
    const shot = (n) => page.screenshot({ path: join(shots, `${name}-${n}.png`) })
    const spoken = (n = 1) => app.waitForFunction((k) => [...document.querySelectorAll('#log p')].filter((p) => p.textContent.startsWith('Amanda:')).length >= k, n, { timeout: 60000 })
    const lines = () => app.$$eval('#log p', (ps) => ps.map((p) => p.textContent))
    const say = async (text) => { await app.fill('#say', text); await app.click('#send') }
    const state = (s) => app.waitForFunction((x) => window.amandaTest.talk.state === x, s, { timeout: 60000 })
    await run({ page, app, ready, shot, spoken, lines, say, state, context })
    assert.deepEqual(problems, [], 'errors on the page')
    assert.deepEqual(outside, [], 'requests to other hosts')
    console.log(`ok    ${name}  ${((Date.now() - t0) / 1000).toFixed(1)}s`)
  } catch (e) {
    failures++
    await page.screenshot({ path: join(shots, `${name}-FAILED.png`) }).catch(() => {})
    console.log(`FAIL  ${name}\n${e.stack ?? e}\n${problems.join('\n')}`)
  }
  await context.close()
}


// Opening on a slower line and a slower processor. The picture is drawn small, because this
// machine has no graphics card: what is measured is everything that comes before the drawing.
for (const mbps of [20, 50]) {
  await scenario(`load-${mbps}`, { ...PHONE, deviceScaleFactor: 0.4 }, { mbps }, async ({ app, ready }) => {
    await ready()
    await app.waitForTimeout(500)
    const got = await app.evaluate(() => ({ lines: amandaTest.timeline.text(), still: amandaTest.timeline.still, live: amandaTest.readings.data.onScreen, picture: !!document.querySelector('meta[name=theme-color]') && performance.getEntriesByName('amanda:still').length,
      twice: Object.entries(performance.getEntriesByType('resource').reduce((n, e) => { if (e.encodedBodySize || e.transferSize) n[e.name] = (n[e.name] ?? 0) + (e.transferSize > 0 ? 1 : 0); return n }, {})).filter(([, n]) => n > 1).map(([n]) => n) }))
    console.log(got.lines.map((l) => '      ' + l).join('\n'))
    assert.deepEqual(got.twice, [], 'fetched twice: the early links in index.html do not match what the code asks for')
    if (got.still != null) assert.ok(got.still < 1000, `the still picture took ${got.still} ms`)
  })
}

// The still must be the live picture's own first frame: no jump when one takes over from the other.
for (const [label, device] of [['phone', PHONE], ['short-phone', { ...PHONE, viewport: { width: 390, height: 690 } }], ['laptop', LAPTOP]]) {
  await scenario(`still-matches-${label}`, device, {}, async ({ page, app, ready }) => {
    if (!(await app.$('#still'))) return console.log('      no still in this build')
    await app.evaluate(() => { delete document.body.dataset.still })   // which hides the still: here it is what is looked at
    const hide = await app.addStyleTag({ content: 'header, footer, #amanda { display: none !important }' })
    await app.waitForFunction(() => document.getElementById('still').complete)
    const before = await page.screenshot({ path: join(shots, `still-${label}.png`) })
    await hide.evaluate((e) => { e.textContent = 'header, footer, #still { display: none !important }' })
    await ready(); await app.waitForTimeout(700)
    const after = await page.screenshot({ path: join(shots, `still-${label}-live.png`) })
    const off = await app.evaluate(async (urls) => {
      const px = await Promise.all(urls.map(async (u) => { const i = new Image(); i.src = u; await i.decode(); const c = new OffscreenCanvas(i.width >> 1, i.height >> 1), g = c.getContext('2d'); g.drawImage(i, 0, 0, c.width, c.height); return g.getImageData(0, 0, c.width, c.height) }))
      const { width: w, height: h } = px[0], grey = px.map(({ data: d }) => Float32Array.from({ length: w * h }, (_, i) => d[i * 4] * .3 + d[i * 4 + 1] * .6 + d[i * 4 + 2] * .1))
      // her head, slid about: where do the two agree best?
      const diff = (dx, dy) => { let s = 0, n = 0; for (let y = h * .15 | 0; y < h * .7; y += 2) for (let x = w * .25 | 0; x < w * .75; x += 2) { s += Math.abs(grey[0][y * w + x] - grey[1][(y + dy) * w + x + dx]); n++ } return s / n }
      let best = [1e9]; for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) { const v = diff(dx, dy); if (v < best[0]) best = [v, dx * 2, dy * 2] }
      return { grey: +diff(0, 0).toFixed(2), shift: best.slice(1) }
    }, [before, after].map((b) => `data:image/png;base64,${b.toString('base64')}`))
    console.log(`      still against live: ${off.grey} of 255 apart, best match shifted ${off.shift.join(', ')} px`)
    assert.ok(off.grey < 6 && off.shift.every((v) => Math.abs(v) <= 2), JSON.stringify(off))
  }, '/?test&still')
}

for (const [label, device] of [['phone', PHONE], ['laptop', LAPTOP]]) {
  await scenario(`talk-${label}`, device, {}, async ({ app, ready, shot, spoken, say, lines, state }) => {
    await shot('0-loading')
    await ready()
    await app.waitForTimeout(1200)
    await shot('1-ready')
    if (!process.env.STUB) {
      const got = await app.evaluate(() => { const { hair, face } = amandaTest; hair?.setQuality(0.4); hair?.setQuality(1); return { hair: !!hair, colour: hair?.meanColour?.length, triangles: face.stats.triangles, scale: face.stats.scale } })
      console.log('      ' + JSON.stringify(got))
      assert.ok(got.hair && got.colour === 3 && got.triangles > 50000, 'a real part is missing')
    }
    await app.click('#hello')
    await app.waitForSelector('#caption .on')
    await shot('2-greeting')
    const lean = await app.evaluate(() => { const t = [...amandaTest.tracks.values()].at(-1), l = t; let nod = 0, shut = 0; for (let ms = 0; ms < t.durationMs; ms += 20) { nod = Math.max(nod, l.accent?.(ms).nod ?? 0); shut = Math.max(shut, l.closure?.(ms) ?? 0) } return { kind: amandaTest.voice.kind, nod, shut } })
    if (lean.kind !== 'silent') assert.ok(lean.nod > 0.1 && lean.shut > 0.8, JSON.stringify(lean))
    await spoken(1)
    await say('What was the weather like?')
    await state('thinking')
    await app.waitForTimeout(150)
    await shot('3-thinking')
    await state('speaking')
    await app.waitForTimeout(900)
    await shot('4-speaking')
    await spoken(2)
    assert.deepEqual((await lines()).map((l) => l.split(':')[0]), ['Amanda', 'You', 'Amanda'])
    const s = (await app.evaluate(() => fakeLog.samples))[0]
    assert.deepEqual([s.model, s.effort, s.cache], ['claude-sonnet-5', 'low', false])
    await app.click('#open')
    await app.waitForTimeout(1300)
    await shot('5-readings')
    const text = await app.evaluate(() => window.amandaTest.readings.text())
    console.log(text.split('\n').map((l) => '      ' + l).join('\n'))
    assert.match(text, /Tap to first word: [\d.]+ s/)
    assert.ok(!(await app.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'sideways scroll')
    const small = await app.$$eval('button', (bs) => bs.filter((b) => b.offsetParent && b.id !== 'touch').map((b) => [b.id, b.getBoundingClientRect().width, b.getBoundingClientRect().height]).filter(([, w, h]) => w < 44 || h < 44))
    assert.deepEqual(small, [], 'tap targets under 44px')
    assert.equal(await app.$eval('#say', (e) => getComputedStyle(e).fontSize), '16px')
  })
}

await scenario('interrupt', PHONE, { replies: ['One two three four five six seven eight nine ten eleven twelve. Then thirteen, fourteen, fifteen, sixteen, seventeen, eighteen, nineteen and twenty, which is quite enough counting for one afternoon. This sentence is never heard by anybody at all.', 'Of course.'] }, async ({ app, ready, spoken, say, state, lines, shot }) => {
  await ready(); await app.click('#hello'); await spoken(1)
  await say('Count for me'); await state('speaking'); await app.waitForTimeout(1300)
  await app.click('#touch', { position: { x: 195, y: 250 } })
  await state('listening')
  await app.waitForFunction(() => /interrupted/.test(document.getElementById('log').textContent))
  await app.waitForTimeout(150)
  await shot('stopped')
  // How far she got depends on how fast this machine draws, so the caption is held to what was logged as heard.
  const l = (await lines()).at(-1), shown = (await app.textContent('#caption')).trim(), heard = l.replace(/^Amanda: /, '').replace(/\s*\(?interrupted\)?\.?\s*$/i, '').trim()
  console.log(`      heard "${heard}" / caption "${shown}"`)
  assert.match(l, /^Amanda: One two/); assert.doesNotMatch(l, /anybody at all/)
  assert.ok(shown && heard.endsWith(shown), `caption "${shown}" is not the end of what was heard, "${heard}"`)
  await say('Thank you'); await spoken(3)
  const s = (await app.evaluate(() => fakeLog.samples)).at(-1).input
  assert.match(s.at(-1).content, /You were interrupted/)
  assert.ok(l.startsWith(`Amanda: ${s.at(-2).content}`), 'Claude is told what was heard')
  assert.match(await app.evaluate(() => { const b = document.getElementById('send'); return b.getAttribute('aria-label') }), /Send|Stop/)
})

await scenario('slow-first-text', PHONE, { firstMs: 5000 }, async ({ app, ready, spoken, say, state, shot, lines }) => {
  await ready(); await app.click('#hello'); await spoken(1)
  await say('First'); await state('thinking')
  await app.waitForTimeout(4400); await shot('asking-permission')
  await spoken(2)
  await say('Second'); await app.waitForTimeout(3800); await shot('filler')
  const kind = await app.evaluate(() => amandaTest.voice.kind)
  if (kind !== 'silent') assert.match(await app.textContent('#caption'), /Let me/)
  assert.equal(await app.evaluate(() => amandaTest.talk.state), 'thinking')
  await spoken(3)
  assert.ok(!(await lines()).some((x) => /Let me/.test(x)))
})

await scenario('refused', PHONE, { error: 'refused', partial: true }, async ({ app, ready, spoken, say, shot, lines }) => {
  await ready(); await app.click('#hello'); await spoken(1)
  await say('Something bad'); await spoken(2)
  assert.match((await lines()).at(-1), /rather not/)
  assert.deepEqual(await app.evaluate(() => amandaTest.talk.history.map((m) => m.role)), ['assistant'])
  await shot('after')
})

await scenario('rate-limited', PHONE, { error: 'rate_limited', reason: 'usage_limit' }, async ({ app, ready, spoken, say, shot }) => {
  await ready(); await app.click('#hello'); await spoken(1)
  await say('Are you there?')
  await app.waitForFunction(() => /usage limit/.test(document.getElementById('notice').textContent))
  assert.equal(await app.inputValue('#say'), 'Are you there?')
  await shot('notice')
})

await scenario('no-claude', PHONE, { claude: false }, async ({ app, ready, spoken, say, shot }) => {
  await ready(); await app.click('#hello'); await spoken(1)
  await say('Hello?'); await spoken(2)
  assert.match(await app.textContent('#who'), /Practice lines/)
  assert.ok(await app.isHidden('#mic'))
  await shot('labelled')
})

await scenario('stopped-while-thinking', PHONE, { firstMs: 60000 }, async ({ app, ready, spoken, say, state, shot }) => {
  await ready(); await app.click('#hello'); await spoken(1)
  await say('Never mind this'); await state('thinking')
  await app.waitForSelector('#caption.wait')
  await app.click('#send')
  await state('listening')
  assert.ok(!(await app.$('#caption.wait')), 'still pretending to think')
  await shot('after')
})

await scenario('claude-too-late', PHONE, { useMs: 6000, trial: { connectMs: 1500 } }, async ({ app, ready, say, spoken, lines, shot }) => {
  await ready(); await app.click('#hello')
  await app.waitForTimeout(300)
  await say('Is anyone there?')
  await app.waitForFunction(() => /Still connecting/.test(document.getElementById('notice').textContent))
  await shot('notice')
  assert.equal(await app.inputValue('#say'), 'Is anyone there?')
  await app.waitForTimeout(5500)
  await app.click('#send'); await spoken(1)
  assert.match((await lines()).at(-1), /cleared up/)
  assert.ok(!(await lines()).some((l) => /most of the morning/.test(l)), 'a practice line answered a real question')
})

await scenario('late-capability', PHONE, { useMs: 8000 }, async ({ app, ready, spoken, say, lines }) => {
  await ready(); await app.click('#hello'); await spoken(1)
  await say('Quick question'); await spoken(2)
  assert.match((await lines()).at(-1), /cleared up/)
})

await scenario('whole-answer-at-once', PHONE, { whole: true, noModel: true }, async ({ app, ready, spoken, say, lines }) => {
  await ready(); await app.click('#hello'); await spoken(1)
  await say('Hi'); await spoken(2)
  assert.match((await lines()).at(-1), /liked it\.$/)
  assert.match(await app.evaluate(() => amandaTest.readings.text()), /default tier, not claude-sonnet-5/)
})

await scenario('dictation', LAPTOP, { dictation: true }, async ({ app, ready, spoken, shot, lines, state }) => {
  await ready(); await app.click('#hello')
  await state('speaking')
  await app.waitForSelector('#mic:not([hidden])')
  await app.waitForTimeout(900)
  await app.click('#mic')
  await state('listening')
  await app.waitForFunction(() => /weather/.test(document.getElementById('say').value))
  await shot('listening')
  await app.click('#mic')
  await app.waitForFunction(() => /You: what is the weather like today/.test(document.getElementById('log').textContent))
  await spoken(2)
  assert.equal(await app.evaluate(() => fakeLog.gestureless), 0)
  assert.match((await lines())[0], /interrupted/)
})

await scenario('framed-and-reloaded', PHONE, { frame: true }, async ({ page, app, ready, spoken, say }) => {
  await ready(); await app.click('#hello'); await spoken(1); await say('Remember seven'); await spoken(2)
  await app.fill('#say', 'half a thought')
  await page.reload()
  const again = page.frames().find((f) => f.url().includes('?test'))
  await again.waitForSelector('body[data-stage=ready]', { timeout: 60000 })
  assert.equal(await again.textContent('#hello'), 'Carry on')
  assert.equal(await again.inputValue('#say'), 'half a thought')
  await again.click('#hello')
  assert.ok(await again.isVisible('#say'))
  assert.equal((await again.evaluate(() => amandaTest.talk.history)).length, 3)
  await page.screenshot({ path: join(shots, 'framed-carried-on.png') })
}, '/host.html')

await scenario('ten-minute-run', PHONE, { trial: { runMs: 6000, stepMs: 2000 } }, async ({ app, ready, spoken, shot }) => {
  await ready(); await app.click('#hello'); await spoken(1)
  await app.click('#open'); await app.click('#run')
  await app.waitForFunction(() => /Finished/.test(document.getElementById('runnote').textContent), null, { timeout: 30000 })
  assert.equal(await app.locator('#runlog li').count(), 3)
  await app.click('#copy')
  await app.waitForFunction(() => document.getElementById('copied').textContent)
  await app.locator('#copy').scrollIntoViewIfNeeded()
  await shot('copied')
  assert.equal((await app.evaluate(() => amandaTest.talk.history)).length, 1, 'practice lines are not history')
})

await scenario('pace', PHONE, {}, async ({ page, app, ready, shot }) => {
  await ready()
  await app.click('#hello')
  await app.waitForFunction(() => document.body.dataset.stage === 'talking' && !amandaTest.voice.speaking, null, { timeout: 60000 })
  await app.click('#open')
  await app.click('#pace label:nth-of-type(3)')
  await app.waitForFunction(() => amandaTest.voice.speaking, null, { timeout: 20000 })
  assert.equal(await app.evaluate(() => amandaTest.voice.pace), 1.18)
  assert.match(await app.evaluate(() => amandaTest.readings.text()), /How fast she talks: Faster/)
  await app.locator('#pace').scrollIntoViewIfNeeded()
  await shot('pace')
  await page.reload(); await ready()
  assert.equal(await app.evaluate(() => amandaTest.voice.pace), 1.18)
})

await scenario('which-voice', PHONE, {}, async ({ page, app, ready, shot }) => {
  asked = []
  await ready(); await app.click('#open'); await app.waitForTimeout(500)
  assert.deepEqual(asked, [], 'fetched before it was opened')
  await app.click('#voices summary')
  await app.waitForFunction(() => document.querySelectorAll('.voice button:not(:disabled)').length === 4)
  await app.click('.voice:nth-of-type(2) button')
  await app.waitForSelector('.voice button[aria-pressed=true]')
  await app.click('.voice:nth-of-type(3) button')
  assert.equal(await app.locator('.voice button[aria-pressed=true]').count(), 1)
  await app.click('.voice:nth-of-type(3) label')
  await app.locator('#copy').scrollIntoViewIfNeeded()
  await shot('open')
  assert.match(await app.evaluate(() => amandaTest.readings.text()), /Preferred voice: Rosie/)
  await page.reload(); await ready()
  assert.match(await app.evaluate(() => amandaTest.readings.text()), /Preferred voice: Rosie/)
})

await scenario('keyboard-up', { ...PHONE, viewport: { width: 390, height: 430 } }, {}, async ({ app, ready, spoken, say, state, shot }) => {
  await ready(); await app.click('#hello'); await spoken(1); await say('Hi'); await state('speaking'); await app.waitForTimeout(700)
  await shot('small')
  const b = await app.$eval('#talk', (e) => e.getBoundingClientRect().bottom)
  assert.ok(b <= 430, `the box ends at ${b}`)
})

await scenario('embed', LAPTOP, { claude: false }, async ({ page }) => {
  await page.screenshot({ path: join(shots, 'embed-closed.png') })
  await page.click('.bubble')
  const f = await (await page.waitForSelector('iframe')).contentFrame()
  await f.waitForSelector('body[data-stage=ready]', { timeout: 60000 })
  await page.waitForTimeout(1000)
  await page.screenshot({ path: join(shots, 'embed-open.png') })
  await f.click('#hello')
  await f.waitForSelector('#caption .on')
  await page.click('.close')
  assert.ok(await page.isVisible('.bubble'))
  assert.ok(await page.isHidden('.panel'))
}, '/shop.html')

// The same page on our own session server, with its stand-in for Claude.
if (!only.length || only.some((o) => 'server'.includes(o))) {
  const out = join(root, 'work/app/server-dist'), port = 18000 + Math.floor(Math.random() * 2000)
  execFileSync('node', [join(root, 'tools/build.mjs'), '--server', `--out=${out}`, ...(process.env.STUB ? [`--stub=${process.env.STUB}`] : [])])
  const child = spawn('node', [join(root, 'server/dev.js')], { env: { ...process.env, PORT: port, STATIC_DIR: out }, stdio: ['ignore', 'pipe', 'inherit'] })
  await new Promise((r) => child.stdout.on('data', (d) => String(d).includes('http://') && r()))
  const ours = base
  base = `http://127.0.0.1:${port}`
  await scenario('server', PHONE, { claude: false }, async ({ app, ready, spoken, say, state, lines, shot }) => {
    await ready(); await app.click('#hello'); await spoken(1)
    await say('Hello there'); await state('speaking'); await app.waitForTimeout(1200)
    await shot('speaking')
    await app.click('#touch', { position: { x: 195, y: 250 } })
    await app.waitForFunction(() => /interrupted/.test(document.getElementById('log').textContent))
    await say('And then?'); await spoken(3)
    await say('[refusal]'); await spoken(4)
    assert.match((await lines()).at(-1), /rather not/)
    assert.match(await app.textContent('#who'), /Not a real person/)
  })
  await scenario('embed-server', LAPTOP, { claude: false, host: ours, shopFrom: base }, async ({ page }) => {
    await page.click('.bubble')
    const f = await (await page.waitForSelector('iframe')).contentFrame()
    assert.ok(f.url().startsWith(base) && page.url().startsWith(ours))
    await f.waitForSelector('body[data-stage=ready]', { timeout: 60000 })
    await f.click('#hello')
    await f.waitForFunction(() => /Amanda:/.test(document.getElementById('log').textContent), null, { timeout: 60000 })
    await f.fill('#say', 'Hello from a shop'); await f.click('#send')
    await f.waitForFunction(() => document.querySelectorAll('#log p').length >= 3, null, { timeout: 60000 })
    assert.match(await f.textContent('#who'), /Not a real person/)
    await page.screenshot({ path: join(shots, 'embed-server.png') })
  }, '/shop.html')
  base = ours
  child.kill()
}

await browser.close(); http.close()
console.log(failures ? `${failures} failed` : 'all passed')
process.exit(failures ? 1 : 0)
