// Streamed text -> speakable phrases. A port of amanda.claude.segmenter.
//
// One deliberate difference. The Python treats the end of the buffer as the end of a
// sentence, so a token ending in "3." or "a." is spoken before "14" or "m." arrives. Here
// a stop that could still turn out to be something else is held until the next chunk.

// Always an abbreviation.
const ABBREVIATIONS = new Set(('mr mrs ms dr prof sr jr st rev hon capt sgt lt col gen ' +
  'e.g i.e etc vs cf approx dept est vol jan feb apr jun jul aug sep sept oct nov dec ' +
  'tue tues wed thu thur thurs fri a.m p.m u.s u.k').split(' '))

// Ordinary words that are only abbreviations before a number: "No. 5", but also "No. I don't".
// The Python holds these always, which made every reply starting "No." slower to begin.
const BEFORE_NUMBER = new Set('no fig sat sun mon mar al'.split(' '))

const SENTENCE_END = /[.!?]+["')\]”’]*(?=\s|$)/g
const CLAUSE_END = /[,;:](?=\s)/g
const HAS_WORD = /[\p{L}\p{N}]/u

export class PhraseSegmenter {
  constructor({ firstPhraseChars = 24, minPhraseChars = 40, maxPhraseChars = 240 } = {}) {
    Object.assign(this, { firstPhraseChars, minPhraseChars, maxPhraseChars })
    this.reset()
  }

  reset() { this.buffer = ''; this.emitted = [] }

  feed(text) {
    this.buffer += text
    const out = []
    let cut
    while ((cut = this.#boundary()) !== null) {
      const phrase = this.#clean(this.buffer.slice(0, cut))
      this.buffer = this.buffer.slice(cut).trimStart()
      if (phrase) { out.push(phrase); this.emitted.push(phrase) }
    }
    return out
  }

  /** Whatever is left. Call once the stream has ended. */
  flush() {
    const rest = this.#clean(this.buffer)
    this.buffer = ''
    if (rest) this.emitted.push(rest)
    return rest || null
  }

  // Punctuation alone ("..." split across two tokens) is not worth a trip to the voice.
  #clean(s) { s = s.replace(/\s+/g, ' ').trim(); return HAS_WORD.test(s) ? s : '' }

  #boundary() {
    const b = this.buffer
    for (const m of b.matchAll(SENTENCE_END)) if (this.#realEnd(m)) return m.index + m[0].length

    const min = this.emitted.length ? this.minPhraseChars : this.firstPhraseChars
    if (b.length >= min) {
      for (const m of b.matchAll(CLAUSE_END)) if (m.index + 1 >= min) return m.index + 1
    }
    if (b.length >= this.maxPhraseChars) {
      const space = b.lastIndexOf(' ', this.maxPhraseChars - 1)
      return space > 0 ? space : this.maxPhraseChars
    }
    return null
  }

  #realEnd(m) {
    const before = this.buffer.slice(0, m.index)
    const after = this.buffer.slice(m.index + m[0].length)
    const atEdge = after === ''
    const dot = m[0] === '.'
    if (!dot) return true

    if (/\d$/.test(before)) return !atEdge

    const word = /([A-Za-z][A-Za-z.]*)$/.exec(before)?.[1]
    if (!word) return true
    const lower = word.toLowerCase().replace(/\.+$/, '')
    if (ABBREVIATIONS.has(lower)) return false
    if (BEFORE_NUMBER.has(lower)) return /\S/.test(after) && !/^\s*\d/.test(after)
    if (word.length === 1) {
      // "J. R. R. Tolkien" is initials; "So do I." is a sentence; "e." may become "e.g."
      if (word === 'I' && !/[A-Z]\.\s*I$/.test(before)) return !atEdge
      if (/[A-Z]/.test(word)) return false
      return !atEdge
    }
    return true
  }
}

/** What a synthesiser would read out literally. The prompt forbids it; this holds when the prompt does not. */
export function speakable(phrase) {
  return phrase
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/[`#*_]+/g, '')
    .replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
}
