// The "Test readings" panel: what this phone really did, and a way to send it on.

const RUN_MS = 10 * 60 * 1000, STEP_MS = 30 * 1000
const secs = (ms) => ms == null ? 'not yet' : `${(ms / 1000).toFixed(ms < 10000 ? 2 : 1)} s`
const fps = (v) => v == null ? 'not yet' : `${Math.round(v)} fps`

export function bytesLoaded() {
  // encodedBodySize is what a first visit downloads, even when this visit came from cache.
  const all = [...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')]
  return all.reduce((n, e) => n + (e.encodedBodySize || e.transferSize || 0), 0)
}

export function createReadings({ $, meter, timeline, facts, sayLine, extraBytes = () => 0, choice = () => null, pace = () => null, runMs = RUN_MS, stepMs = STEP_MS }) {
  const data = { opened: new Date(), onScreen: null, firstWord: null, bytesAtFirstWord: null, replies: [], run: [], runState: null }
  const dialog = $('readings')
  let run = null

  const rows = () => {
    const f = facts()
    const mb = (n) => n ? `${(n / 1e6).toFixed(2)} MB` : 'not reported'
    const last = data.replies.at(-1)
    const all = data.replies.map((r) => r.firstSound).filter((n) => n != null).sort((a, b) => a - b)
    return [
      ['Downloaded so far', mb(bytesLoaded() + extraBytes())],
      ['Needed for her first word', data.bytesAtFirstWord == null ? 'not yet' : mb(data.bytesAtFirstWord[0])],
      ['Voice already arriving by then', data.bytesAtFirstWord == null ? 'not yet' : data.bytesAtFirstWord[1] ? mb(data.bytesAtFirstWord[1]) : 'none'],
      ['Page open to still picture', timeline?.still == null ? 'none shown' : secs(timeline.still)],
      ['Page open to live picture', secs(data.onScreen)],
      ['Tap to first word', secs(data.firstWord)],
      ['Last reply: sent to first word', secs(last?.firstSound)],
      ['Last reply: sent to first text', secs(last?.firstText)],
      ['Replies, middle and slowest', all.length ? `${secs(all[all.length >> 1])}, ${secs(all.at(-1))} (${all.length})` : 'not yet'],
      ['Frames now', fps(meter.current)],
      ['Frames, average', fps(meter.average)],
      ['Frames, slowest second', fps(meter.lowest)],
      ...f,
    ]
  }

  const dl = $('numbers')
  function draw() {
    if (!dialog.open) return
    const list = rows()
    if (dl.children.length !== list.length) dl.replaceChildren(...list.map(() => { const d = document.createElement('div'); d.append(document.createElement('dt'), document.createElement('dd')); return d }))
    list.forEach(([k, v], i) => {
      const [dt, dd] = dl.children[i].children
      if (dt.textContent !== k) dt.textContent = k
      if (dd.textContent !== v) dd.textContent = v
    })
  }
  meter.onSecond(draw)
  $('opening').addEventListener('toggle', () => {
    if ($('opening').open) $('steps').replaceChildren(...timeline.text().map((t) => { const li = document.createElement('li'); li.textContent = t.trim(); return li }))
  })

  const runLine = (r) => `${String(Math.floor(r.s / 60)).padStart(2, '0')}:${String(r.s % 60).padStart(2, '0')}  ${r.avg == null ? 'page was hidden' : `${Math.round(r.avg)} fps, lowest ${Math.round(r.low)}`}`

  function step() {
    const s = Math.round((performance.now() - run.at) / 1000)
    const got = run.seconds
    run.seconds = []
    const r = { s, avg: got.length ? got.reduce((a, b) => a + b, 0) / got.length : null, low: got.length ? Math.min(...got) : null }
    data.run.push(r)
    const li = document.createElement('li')
    for (const t of [runLine(r).slice(0, 5), null, r.avg == null ? 'hidden' : `${Math.round(r.avg)}, low ${Math.round(r.low)}`]) {
      const cell = document.createElement(t === null ? 'i' : 'span')
      if (t === null) cell.style.setProperty('--w', `${Math.min(100, (r.avg ?? 0) / 1.2)}%`); else cell.textContent = t
      li.append(cell)
    }
    $('runlog').append(li)
    if (performance.now() - run.at >= runMs - stepMs / 2) return stop('finished')
    sayLine()
  }
  async function start() {
    data.run = []; data.runState = 'running'
    $('runlog').replaceChildren()
    run = { at: performance.now(), seconds: [] }
    run.off = meter.onSecond((v) => run?.seconds.push(v))
    run.timer = setInterval(step, stepMs)
    $('run').textContent = 'Stop the run'
    sayLine()
    try { run.lock = await navigator.wakeLock?.request('screen') } catch { /* the note already asks for the screen to stay on */ }
  }
  function stop(how) {
    clearInterval(run.timer); run.off(); run.lock?.release?.().catch(() => {})
    run = null; data.runState = how
    $('run').textContent = 'Start the run again'
    $('runnote').textContent = how === 'finished' ? 'Finished. Tap Copy results below.' : 'Stopped early. What was measured is kept below.'
  }
  $('run').onclick = () => run ? stop('stopped early') : start()

  const text = () => [
    `Meet Amanda, test readings, ${data.opened.toLocaleString()}`,
    ...rows().map(([k, v]) => `${k}: ${v}`),
    ...(pace() ? [`How fast she talks: ${pace()}`] : []),
    ...(choice() ? [`Preferred voice: ${choice()}`] : []),
    ...(timeline ? ['', 'Opening the page, step by step:', ...timeline.text()] : []),
    ...(data.replies.length ? ['', 'Each reply (sent to first text / first word):', ...data.replies.map((r, i) => `${i + 1}. ${secs(r.firstText)} / ${secs(r.firstSound)}`)] : []),
    ...(data.runState ? ['', `Ten-minute run, ${data.runState}:`, ...data.run.map(runLine)] : []),
  ].join('\n')

  $('copy').onclick = async () => {
    const plain = $('plain')
    plain.value = text()
    try {
      await navigator.clipboard.writeText(plain.value)
      $('copied').textContent = 'Copied. Paste it to whoever asked.'
    } catch {
      plain.hidden = false
      plain.focus(); plain.select()
      $('copied').textContent = 'Press and hold the text below to copy it.'
    }
  }
  $('open').onclick = () => { dialog.showModal(); draw() }
  $('close').onclick = () => dialog.close()
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close() })

  return {
    data, text,
    needs(list, about) {
      $('about').textContent = about ?? ''
      $('about').hidden = !about
      if (!Array.isArray(list) || !list.length) return
      $('needs').hidden = false
      $('needs').querySelector('ul').replaceChildren(...list.map((t) => { const li = document.createElement('li'); li.textContent = t; return li }))
    },
  }
}

export function deviceFacts(canvas) {
  const n = navigator, ua = n.userAgent
  const os = /iPhone OS ([\d_]+)|iPad.*OS ([\d_]+)|Android ([\d.]+)|Windows NT ([\d.]+)|Mac OS X ([\d_.]+)|(Linux)/.exec(ua)
  let gpu = 'not reported'
  try {
    const gl = canvas.getContext('webgl2'), ext = gl?.getExtension('WEBGL_debug_renderer_info')
    gpu = gl?.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || gpu
  } catch { /* a drawing canvas has no graphics card to name */ }
  const browser = /(CriOS|FxiOS|EdgA?|SamsungBrowser|Firefox|Chrome)\/([\d.]+)/.exec(ua) ?? /(Version)\/([\d.]+).*Safari/.exec(ua)
  return [
    ['Device', os ? os[0].replaceAll('_', '.') : 'unknown'],
    ['Browser', browser ? `${browser[1].replace('Version', 'Safari').replace('CriOS', 'Chrome iOS')} ${browser[2]}` : 'unknown'],
    ['Screen', `${screen.width} by ${screen.height}, ${devicePixelRatio}x`],
    ['Graphics', String(gpu)],
    ['Processor cores, memory', `${n.hardwareConcurrency ?? '?'}, ${n.deviceMemory ? n.deviceMemory + ' GB' : 'not reported'}`],
    ['Connection', n.connection?.effectiveType ?? 'not reported'],
  ]
}
