// Fewer single hairs on a device that cannot keep up.
//
// The face gives up picture resolution first, by itself. Only when it has none left to give and
// the picture is still slow do the hairs go, a few at a time. Each step has to earn its place: an
// iPhone saving power draws 30 times a second however little there is to draw, and thinning her
// hair for that would cost her looks and gain nothing. A step that did not help is taken back, and
// that is the end of it.

const SLOW = 50, FLOOR = 0.51, PATIENCE = 4, GAIN = 3, STEPS = [0.75, 0.55, 0.4]
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length

export function createThinning({ hair, scale, active = () => true }) {
  let recent = [], step = 0, quality = 1, trial = null, done = !hair?.setQuality
  const set = (q) => { quality = q; hair.setQuality(q) }
  return {
    second(fps) {
      if (done) return
      if (!active()) { recent = []; return }
      if (trial) {
        // The first second after a change is half old picture, half new.
        if (trial.seen++ === 0) return
        recent.push(fps)
        if (recent.length < PATIENCE) return
        if (mean(recent) < trial.before + GAIN) { set(trial.quality); done = true }
        trial = null
        recent = []
        return
      }
      if (fps >= SLOW || scale() > FLOOR) { recent = []; return }
      recent.push(fps)
      if (recent.length < PATIENCE) return
      if (step >= STEPS.length) { done = true; return }
      trial = { before: mean(recent), quality, seen: 0 }
      recent = []
      set(STEPS[step++])
    },
    get quality() { return quality },
  }
}
