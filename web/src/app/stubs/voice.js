// No sound: a clock that behaves like a voice, and a mouth that only flaps.
export async function createVoice() {
  const on = { start: [], end: [], kind: [], error: [] }
  let queue = [], now = null, done = [], timer = 0
  const next = () => {
    const u = queue.shift()
    if (!u) { now = null; done = []; return }
    const durationMs = 250 + u.text.length * 62
    now = { ...u, t0: performance.now(), durationMs }
    const track = { durationMs, sample: (ms) => ({ jawOpen: 0.22 * Math.abs(Math.sin(ms / 85)) }) }
    for (const f of on.start) f({ id: u.id, text: u.text, track, durationMs })
    timer = setTimeout(() => { const { id, text } = now; done.push(text); now = null; for (const f of on.end) f({ id, text }); if (!now) next() }, durationMs)
  }
  return {
    kind: 'silent', exact: false,
    on: (n, f) => on[n].push(f),
    say(u) { queue.push(u); if (!now) { now = {}; setTimeout(next, 60) } },
    position: () => now?.id ? { id: now.id, ms: performance.now() - now.t0 } : null,
    async stop({ fadeMs = 80 } = {}) {
      clearTimeout(timer)
      const part = now?.id ? now.text.slice(0, now.text.length * Math.min(1, (performance.now() - now.t0) / now.durationMs)).replace(/\S*$/, '') : ''
      const heardText = [...done, part].join(' ').trim()
      queue = []; now = null; done = []
      await new Promise((r) => setTimeout(r, fadeMs))
      return { heardText }
    },
  }
}
