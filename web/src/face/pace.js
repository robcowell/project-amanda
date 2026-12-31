// How large a picture the device can draw in time. Judged by the middle frame of a window, so one hiccup means nothing.
//
// Less resolution only helps a device that is short of fill rate. An iPhone in Low Power Mode, or a browser held to 30, draws 30 a second
// whatever it is given: so a smaller picture is a trial, and if it is no faster the old size comes back and stays.
const GOOD = 50, UP = 56, MIN = .5;
export function createPacer(apply) {
  let last = 0, t = [], span = 0, scale = 1, warm = 1, trial = null, held = 0, calm = 0, wait = 3, rose = 0, off = false; const p = { fps: 0, frame, reset, off() { off = true; }, get scale() { return scale; }, /** slow, and a smaller picture was tried and did not help: something else must give */ get held() { return held > 0; } };
  function reset() { last = 0; t = []; span = 0; }
  const set = (s) => { scale = Math.min(1, Math.max(MIN, s)); warm = 1; calm = 0; apply(scale); };
  function frame(now) {
    const dt = now - last, first = !last; last = now; if (first || dt <= 0 || dt > 6) { t = []; span = 0; return; }        // asleep or in another tab, not slow
    t.push(dt); span += dt; if (span < .75 || t.length < (span > 3 ? 2 : 4)) return;
    const fps = 1 / [...t].sort((a, b) => a - b)[t.length >> 1]; t = []; span = 0; p.fps = Math.round(fps); if (off || warm-- > 0) return; warm = 0;
    if (trial) { if (fps > trial.fps * 1.12) { trial = null; held = 0; } else if (trial.next) { const s = trial.next; trial.next = 0; set(s); return; } else { held = trial.fps; const s = trial.scale; trial = null; set(s); return; } }
    if (rose && fps < rose * .93) { rose = 0; wait = Math.min(60, wait * 2); set(scale / 1.18); return; } rose = 0;           // a step up that cost frames goes straight back
    if (fps < GOOD && scale > MIN && !(held && fps > held * .82)) { calm = 0; trial = { fps, scale, next: fps > 24 ? scale * .62 : 0 }; set(scale * (fps < 24 ? .6 : .8)); return; }
    if (scale < 1 && ++calm > (fps > UP ? wait : wait * 6)) { rose = fps; set(scale * 1.18); }
  }
  return p;
}
