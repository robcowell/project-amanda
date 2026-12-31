// A voice that takes real (short) time, and a `sample` as strict as the platform's.

export function fakeVoice({ msPerWord = 2, leadMs = 1, onStop } = {}) {
  const on = { start: [], end: [] }, said = [], pause = (ms) => new Promise((r) => setTimeout(r, ms))
  let queue = [], now = null, whole = [], playing = null, gen = 0
  const fire = (n, d) => on[n].forEach((f) => f(d))
  async function play(g) {
    while (queue.length) {
      const u = queue.shift(), words = u.text.split(' '), durationMs = words.length * msPerWord
      await pause(leadMs)
      if (g !== gen) return
      now = { u, words, t0: performance.now() }
      fire('start', { id: u.id, text: u.text, durationMs, track: { durationMs, sample: () => ({}) } })
      await pause(durationMs)
      if (g !== gen) return
      whole.push(u.text); now = null
      fire('end', { id: u.id, text: u.text })
    }
    playing = null; whole = []
  }
  return {
    kind: 'device', exact: true, said,
    on(n, f) { on[n].push(f) },
    say(u) { said.push(u); queue.push(u); playing ??= play(gen) },
    position() { return now && { id: now.u.id, ms: performance.now() - now.t0 } },
    async stop() {
      onStop?.()
      const part = now ? now.words.slice(0, Math.floor((performance.now() - now.t0) / msPerWord)).join(' ') : ''
      const heardText = [...whole, part].join(' ').trim()
      gen++; queue = []; now = null; whole = []; playing = null
      await pause(2)
      return { heardText }
    },
  }
}

export function fakeSample({ reply, delayMs = 1, error } = {}) {
  const calls = [], jsonCalls = []
  const check = (input, o) => {
    if (typeof input === 'string') { if (!input) throw { code: 'invalid_request' }; return }
    if (!input.length || input[0].role !== 'user' || input.at(-1).role !== 'user') throw { code: 'invalid_request', message: 'must start and end on user' }
    for (const m of input) if (!['user', 'assistant'].includes(m.role) || !m.content?.trim()) throw { code: 'invalid_request', message: 'bad turn' }
    if (o?.signal && !(o.signal instanceof AbortSignal)) throw { code: 'invalid_request' }
  }
  const sample = async (input, o = {}) => {
    calls.push([input, o])
    check(input, o)
    await new Promise((r) => setTimeout(r, delayMs))
    if (error) throw error
    if (o.signal?.aborted) throw { code: 'cancelled' }
    o.onText?.({ text: reply, delta: reply })
    return { text: reply, truncated: false, modelApplied: o.model, modelTierApplied: 'default' }
  }
  sample.json = async (input, o = {}) => { jsonCalls.push([input, o]); check(input, o); return { preset: 'warm', intensity: 0.2 } }
  return Object.assign(sample, { calls, jsonCalls })
}
