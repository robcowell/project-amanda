// Frame rate as the viewer gets it: counted from the gaps between frames that were drawn.

export function createMeter() {
  let last = null, bucket = null, seconds = [], current = null, lowest = null, warm = 0
  const roll = (now) => {
    const fps = bucket.frames / ((now - bucket.at) / 1000)
    current = fps
    if (warm++ > 2) { seconds.push(fps); if (seconds.length > 1200) seconds.shift(); lowest = Math.min(lowest ?? Infinity, fps) }
    listeners.forEach((f) => f(fps))
    bucket = { at: now, frames: 0 }
  }
  const listeners = new Set()
  return {
    frame(now) {   // ms
      // A gap this long is a hidden page or a paused frame, not a slow one.
      if (last === null || now - last > 1500) { bucket = { at: now, frames: 0 }; last = now; return }
      last = now
      bucket.frames++
      if (now - bucket.at >= 1000) roll(now)
    },
    pause() { last = null },
    onSecond(f) { listeners.add(f); return () => listeners.delete(f) },
    get current() { return current },
    get lowest() { return lowest },
    get average() { return seconds.length ? seconds.reduce((a, b) => a + b, 0) / seconds.length : null },
  }
}
