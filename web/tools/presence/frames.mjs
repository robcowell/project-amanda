// Moments of her behaviour, as data any renderer can draw. Everything goes through the
// real engine and composer; the stills only hold the wandering and the blinks still.

import { PRESETS, PresenceEngine } from '../../src/presence/index.js';
import { createComposer } from '../../src/perform/index.js';

export const event = (name, payload = {}) => ({ version: 1, event: name, payload });

/** One preset, held at one intensity until everything has arrived. Looking at you. */
export function still(preset, intensity, { mouth = null, extras = {} } = {}) {
  const engine = new PresenceEngine({ seed: 11 });
  const composer = createComposer();
  const base = engine.tick(0);
  const parts = { ...base.parts, aim: [0, 0], head: [0, 0], drift: [0, 0, 0], breath: 0, blinkStartedAt: null };
  return composer.composeFrame(
    { ...base, t: 1, preset, intensity, eye_yaw: 0, eye_pitch: 0, parts }, mouth, extras,
  );
}

/** Run a script of [seconds, envelope | (composer, now) => void] and keep some frames. */
export function play(script, times, { seed = 11, composer = createComposer(), fps = 60, extras } = {}) {
  const engine = new PresenceEngine({ seed });
  const pending = [...script].sort((a, b) => a[0] - b[0]);
  const wanted = [...times];
  const out = [];
  for (let i = 0; wanted.length; i++) {
    const now = i / fps;
    while (pending.length && pending[0][0] <= now) {
      const what = pending.shift()[1];
      if (typeof what === 'function') what(composer, now); else engine.handle(what, now);
    }
    const state = engine.tick(now);
    const frame = composer.composeFrame(state, null, extras?.(now) ?? {});
    if (now >= wanted[0] - 1e-9) { wanted.shift(); out.push({ now, state, ...frame }); }
  }
  return out;
}

export { PRESETS };
