// Canned replies through the real segmenter, voice and face. For tests, and for a page where
// Claude cannot be reached, where the screen says so. It does not read what it is told, on
// purpose: a stand-in that seemed to answer would be believed.

export const REPLIES = [
  'It rained most of the morning, but it cleared up around three. Dr. Patel said the walk did him good.',
  "I'm not sure, honestly. The reading was 3.14 exactly, which surprised everyone, and nobody has managed to reproduce it since.",
  'Well, I suppose the honest answer is that nobody really knows, and that is probably the interesting part of it.',
  "Yes. That one I'm confident about.",
  "That's a longer story than it sounds. The short version is that the first attempt failed, the second worked by accident, and the third is the one everybody remembers.",
]
const DIRECTIONS = [['neutral_attentive', 0.14], ['warm', 0.22], ['considering', 0.26], ['mildly_amused', 0.3], ['neutral_attentive', 0.12], ['concerned', 0.28], ['uncertain', 0.2]]

const wait = (ms, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) return reject({ code: 'cancelled' })
  const id = setTimeout(resolve, ms)
  signal?.addEventListener('abort', () => { clearTimeout(id); reject({ code: 'cancelled' }) }, { once: true })
})

export function createScriptedBrain({ replies = REPLIES, latencyMs = 600, wordMs = 40, classifyMs = 500 } = {}) {
  let n = 0, d = 0
  return {
    kind: 'scripted', label: 'Practice lines, not Claude', info: {},
    async think({ signal, onText }) {
      const reply = replies[n++ % replies.length]
      await wait(latencyMs, signal)
      let text = ''
      for (const delta of reply.match(/\s*\S+/g)) {
        text += delta
        onText({ text, delta })
        await wait(wordMs, signal)
      }
      return text
    },
    async classify({ signal }) {
      await wait(classifyMs, signal)
      const [preset, intensity] = DIRECTIONS[d++ % DIRECTIONS.length]
      return { preset, intensity }
    },
  }
}
