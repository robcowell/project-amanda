// Where the time goes between opening the page and seeing her, in plain words, for Test readings.
//
// Nothing here changes what the page does. It listens to the few browser calls that cost time
// while she loads, and lets go of them once she has been drawn. Any part may add a line of its
// own with performance.mark('amanda:plain words').

const now = () => performance.now()
const MARK = 'amanda:'

// Which program is which, by a name only its source has. A new one is still counted, unnamed.
const PROGRAMS = [['skin', /uFlush/], ['eyes', /uPupil/], ['mouth', /uOpen/], ['shirt', /uCloth/], ['lens', /uFocus/], ['loose hairs', /uGloss[^]*uCount|uCount[^]*uGloss/], ['hair locks', /uHash/], ['scalp', /uScalp/], ['brows and lashes', /uHair\b/],
  ['curves', /uM,ivec3/], ['shape', /uEyeD/], ['shape direction', /uRN[^]*log2/], ['light on skin', /uHeadM/]]
const FILES = [[/face\.bin/, 'face shape'], [/relief\./, 'skin relief'], [/skin\./, 'skin colour'], [/skin2\./, 'scalp and neck colour'], [/hair\.bin/, 'hair'], [/skin-occlusion/, 'hair shadow'], [/greetings\.json/, 'hello words'], [/hello-/, 'hello recordings'], [/still/, 'still picture'], [/trial\.json/, 'settings'], [/\.js$/, 'code']]

export function createTimeline() {
  const undo = [], notes = [], pictures = [], programs = new Map()
  let done = null

  const hook = (on, name, make) => {
    const was = on?.[name]
    if (typeof was !== 'function') return
    const mine = make(was)
    on[name] = mine
    undo.push(() => { if (on[name] === mine) on[name] = was })
  }

  hook(globalThis, 'createImageBitmap', (was) => function (...a) {
    const from = now(), p = was.apply(this, a)
    p.then(() => pictures.push({ from, to: now() }), () => {})
    return p
  })
  const GL = globalThis.WebGL2RenderingContext?.prototype
  if (GL) {
    const sources = new WeakMap(), parts = new WeakMap()
    hook(GL, 'shaderSource', (was) => function (s, text) { sources.set(s, text); return was.call(this, s, text) })
    hook(GL, 'attachShader', (was) => function (p, s) { parts.set(p, (parts.get(p) ?? '') + sources.get(s)); return was.call(this, p, s) })
    hook(GL, 'linkProgram', (was) => function (p) {
      const from = now()
      was.call(this, p)
      programs.set(p, { from, waited: now() - from, ready: null, name: PROGRAMS.find(([, r]) => r.test(parts.get(p) ?? ''))?.[0] })
    })
    // Linking happens elsewhere; the page stands still at the first question about the result.
    for (const ask of ['getProgramParameter', 'getProgramInfoLog', 'getActiveUniform', 'getUniformLocation']) hook(GL, ask, (was) => function (p, ...a) {
      const got = programs.get(p)
      if (!got || got.ready || a[0] === 0x91B1) return was.call(this, p, ...a)   // COMPLETION_STATUS_KHR does not wait
      const from = now(), r = was.call(this, p, ...a)
      got.ready = now(); got.waited += got.ready - from
      return r
    })
  }

  const s = (ms) => `${(ms / 1000).toFixed(2)} s`
  function lines() {
    const out = notes.map((n) => [...n]), end = done ?? now()
    const nav = performance.getEntriesByType('navigation')[0]
    if (nav?.responseEnd) out.push([nav.responseEnd, `page arrived (asked for at ${s(nav.requestStart)})`])
    const still = performance.getEntriesByName(MARK + 'still')[0]?.startTime
    if (still != null) out.push([still, 'still picture of her showing'])
    for (const m of performance.getEntriesByType('mark')) if (m.name.startsWith(MARK) && m.name !== MARK + 'still') out.push([m.startTime, m.name.slice(MARK.length)])

    const groups = new Map()
    for (const e of performance.getEntriesByType('resource')) {
      if (e.startTime > end || !e.responseEnd) continue
      const what = FILES.find(([r]) => r.test(new URL(e.name, location.href).pathname))?.[1]
      if (!what) continue
      const g = groups.get(what) ?? { from: Infinity, to: 0, bytes: 0, n: 0, first: Infinity }
      g.from = Math.min(g.from, e.startTime); g.to = Math.max(g.to, e.responseEnd); g.bytes += e.encodedBodySize || e.transferSize || 0; g.n++
      if (e.responseStart) g.first = Math.min(g.first, e.responseStart)
      groups.set(what, g)
    }
    for (const [what, g] of groups) out.push([g.to, `${what} arrived (${g.bytes ? `${Math.round(g.bytes / 1000)} KB, ` : ''}asked for at ${s(g.from)}${g.first < Infinity && g.first - g.from > 1 ? `, first byte ${s(g.first)}` : ''})`])

    const seen = pictures.filter((p) => p.from <= end)
    if (seen.length) { const last = Math.max(...seen.map((p) => p.to)); out.push([last, `${seen.length} pictures decoded (slowest took ${s(Math.max(...seen.map((p) => p.to - p.from)))})`]) }

    const links = [...programs.values()].filter((p) => p.from <= end)
    if (links.length) {
      const slow = [...links].sort((a, b) => b.waited - a.waited).slice(0, 4).map((p) => `${p.name ?? 'another'} ${s(p.waited)}`)
      out.push([Math.min(...links.map((p) => p.from)), 'graphics programs begun'])
      out.push([Math.max(...links.map((p) => p.ready ?? p.from)), `${links.length} graphics programs ready (page stood still ${s(links.reduce((n, p) => n + p.waited, 0))} for them; slowest: ${slow.join(', ')})`])
    }
    return out.sort((a, b) => a[0] - b[0])
  }

  return {
    /** Something the page itself knows: note('her face built'). */
    note(what, at = now()) { notes.push([at, what]) },
    at: (what) => notes.find(([, w]) => w.startsWith(what))?.[0] ?? null,
    get still() { return performance.getEntriesByName(MARK + 'still')[0]?.startTime ?? null },
    /** She has been drawn: stop listening. */
    finish() { if (done != null) return; done = now(); for (const f of undo.splice(0)) f() },
    lines, text: () => lines().map(([ms, what]) => `${(ms / 1000).toFixed(2).padStart(5)} s  ${what}`),
  }
}

/** One for the page, begun as early as its code runs. */
export const timeline = createTimeline()
timeline.note('code begins to run')
