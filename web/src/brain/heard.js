// How much of an utterance reached the listener, as she wrote it.

const HAS = /[\p{L}\p{N}]/u
const words = (s) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s]/gu, '').split(/\s+/).filter(Boolean)

/** `phrases`: [{ id, text, started, ended, heard? }] in order. `report`: what voice.stop() gave,
 *  { heardText, heard?: [{ id, text }] }. The list is exact. A bare heardText may cover the whole
 *  utterance, the last few phrases or only the one in progress, so finished words are matched
 *  off its front before the rest is read as the phrase in progress. */
export function heardOf(phrases, { heardText, heard } = {}) {
  const done = phrases.filter((p) => p.started && p.ended).map((p) => p.heard ?? p.text).filter(Boolean)
  const current = phrases.find((p) => p.started && !p.ended)
  if (current) {
    let rest
    if (Array.isArray(heard)) rest = words(heard.find((h) => h.id === current.id)?.text ?? '')
    else {
      const before = words(done.join(' '))
      rest = words(heardText ?? '')
      for (let from = 0; from < before.length; from++) {
        const tail = before.slice(from)
        if (tail.length <= rest.length && tail.every((w, i) => w === rest[i])) { rest = rest.slice(tail.length); break }
      }
    }
    const written = current.text.split(/\s+/)
    done.push(written.slice(0, countWritten(written, rest)).join(' '))
  }
  return done.join(' ').trim()
}

// "Dr. Patel" may be reported as "Doctor Patel": walk both, tolerating a changed word.
function countWritten(written, rest) {
  let n = 0, used = 0
  while (n < written.length && used < rest.length) {
    used += Math.max(words(written[n]).length, HAS.test(written[n]) ? 1 : 0)
    n++
  }
  return n
}
