// What her mouth does once the sound has gone, so it never snaps shut.
//
// After a finished phrase the track itself knows how the lips settle: it is sampled on past its
// end. Cut off mid-word there is no such ending, so the last shape is let go.

const RELEASE_S = 0.07

export function createLips() {
  let last = {}, lastNow = 0, lastMs = 0, tail = null
  return {
    /** The voice finished this track: called before position() moves on. */
    ended(track) { tail = track ? { track, from: null } : null },
    at(track, ms, now) {
      const dt = Math.max(0, now - lastNow)
      lastNow = now
      if (track) { tail = null; lastMs = ms; return (last = track.sample(ms)) }
      if (tail) {
        tail.from ??= now
        const over = (now - tail.from) * 1000
        const end = Math.max(lastMs, tail.track.durationMs || 0)
        if (over <= (tail.track.tailMs ?? 380)) return (last = tail.track.sample(end + over))
        tail = null
      }
      const keep = Math.exp(-dt / RELEASE_S), out = {}
      for (const k in last) if (last[k] * keep > 0.004) out[k] = last[k] * keep
      return (last = out)
    },
  }
}
