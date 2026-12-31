// The words she is saying, lit as they are heard.

export function createCaptions(el, { reduced = false } = {}) {
  let id = null, spans = [], starts = () => [], lit = -1, track = null
  return {
    show(phrase) {
      id = phrase.id
      el.className = ''
      const words = phrase.text.split(/\s+/)
      // Asked each frame: a voice corrects its times as it makes the later parts of a phrase.
      const guess = wordStarts(words, phrase)
      track = phrase.track
      starts = () => given(words, track) ?? guess
      spans = words.map((w) => { const s = document.createElement('span'); s.textContent = w; if (reduced) s.className = 'on'; return s })
      el.replaceChildren(...spans.flatMap((s) => [s, ' ']))
      lit = -1
      el.scrollTop = 0
    },
    /** `position` is what is being heard now, never a clock of our own. */
    update(position) {
      if (!position || position.id !== id || reduced) return
      const at = starts()
      while (lit + 1 < at.length && at[lit + 1] <= position.ms) spans[++lit].className = 'on'
      // A long sentence scrolls with her instead of climbing over her face.
      if (lit >= 0 && el.scrollHeight > el.clientHeight + 2) el.scrollTop = spans[lit].offsetTop - el.offsetTop - spans[lit].offsetHeight
    },
    finish() { for (const s of spans) s.className = 'on' },
    /** Cut off: keep only the words of this phrase that `heard`, the whole of what was, ends with. */
    cut(heard) {
      if (!spans.length) return
      const words = spans.map((s) => s.textContent)
      let n = words.length
      while (n && !heard.endsWith(words.slice(0, n).join(' '))) n--
      spans.forEach((s, i) => { s.className = 'on'; if (i >= n) s.remove() })
      id = null; spans = []
    },
    waited() { el.classList.remove('wait') },
    you(text, waiting) { id = null; spans = []; el.textContent = text; el.className = waiting ? 'you wait' : 'you' },
    clear() { id = null; spans = []; el.replaceChildren(); el.className = '' },
  }
}

const given = (words, track) => {
  const w = track?.words
  return Array.isArray(w) && w.length === words.length && Number.isFinite(w[0]?.t0) ? w.map((x) => x.t0) : null
}

/** Real word times when the voice has them, otherwise in proportion to length. */
export function wordStarts(words, { track, durationMs }) {
  const real = given(words, track)
  if (real) return real
  const total = durationMs || track?.durationMs || words.join(' ').length * 62
  const weight = words.map((w) => w.length + 1 + (/[,;:]["')]*$/.test(w) ? 3 : 0))
  const sum = weight.reduce((a, b) => a + b, 0)
  let at = 0
  return weight.map((w) => { const t = (at / sum) * total; at += w; return t })
}
