// Presence: what she does while nobody is directing her, and how she takes direction.
//
//     const p = new PresenceEngine({ seed });
//     p.handle(envelope, now);        // protocol v1, object or JSON string
//     const state = p.tick(now);      // one FaceState per frame, seconds
//
// A port of amanda/presence/engine.py. Its Python is the reference, and
// test/presence.test.js holds this one to it: same draws, same face, to 1e-6.
//
// Signs are the reference's. Yaw is positive towards HER RIGHT, as Unreal reads it, so
// `slightly_left` is her left; src/perform turns that into the renderer's convention.
// `brow_left` and `smile_left` are her left too.

import { decode, parse } from './protocol.js';
import { choice, createRng, uniform } from './random.js';
import { BlinkScheduler, BreathScheduler, DriftScheduler, GazeScheduler } from './schedulers.js';
import { PerformanceSmoother } from './smoothing.js';

export * from './protocol.js';
export { createRng } from './random.js';
export { GAZE_ANGLES } from './schedulers.js';
export { PRESET_SHAPES } from './smoothing.js';

const clamp01 = (v) => Math.max(0, Math.min(1, v));

export class PresenceEngine {
  speaking = false;
  thinking = false;
  listening = false;
  userPresent = false;
  utteranceId = null;
  /** What `handle` could not use, or had to correct: { ignored, corrected, last }. */
  problems = { ignored: 0, corrected: 0, last: null };

  #asymmetry; #lastNow = null; #onProblem;

  /**
   * @param seed       same seed, same behaviour. Default: different every visit.
   * @param rng        a source of draws, in place of a seed; the tests use it.
   * @param onProblem  called with a string when a message is refused or corrected.
   */
  constructor({ seed, rng = createRng(seed), onProblem = () => {} } = {}) {
    this.#onProblem = onProblem;
    this.blink = new BlinkScheduler(rng);
    this.gaze = new GazeScheduler(rng);
    this.breath = new BreathScheduler(rng);
    this.drift = new DriftScheduler(rng);
    this.smoother = new PerformanceSmoother();
    // A small constant bias, drawn once: a symmetrical face reads as synthetic, and a
    // per-frame random one would look like a twitch.
    this.#asymmetry = uniform(rng, 0.10, 0.20) * choice(rng, [-1, 1]);
  }

  /** Apply one envelope. Never throws; returns whether it was understood. */
  handle(raw, now) {
    const decoded = decode(raw);
    const message = decoded.ok ? parse(decoded.envelope) : decoded;
    if (!message.ok) {
      this.problems.ignored += 1;
      this.#report(message.error);
      return false;
    }
    if (message.warnings.length) {
      this.problems.corrected += message.warnings.length;
      this.#report(message.warnings.join('; '));
    }

    const { event, payload } = message;
    switch (event) {
      case 'performance.update': this.smoother.apply(payload, now); break;
      case 'gaze.set_target': this.gaze.command(now, payload.target, payload.hold_ms); break;
      case 'speech.prepare': this.utteranceId = payload.utterance_id; break;
      case 'speech.started':
        this.speaking = true;
        this.utteranceId = payload.utterance_id;
        break;
      case 'speech.completed':
      case 'speech.cancelled':
        this.speaking = false;
        this.utteranceId = null;
        break;
      case 'assistant.thinking_started': this.thinking = true; break;
      case 'assistant.thinking_ended': this.thinking = false; break;
      case 'user.speech_started': this.listening = true; break;
      case 'user.speech_ended': this.listening = false; break;
      case 'user.detected': this.userPresent = payload.present; break;
      case 'avatar.reset': this.reset(); break;
      default: break; // session.* and gesture.trigger: understood, nothing to do
    }
    return true;
  }

  /** Drop the mood, keep the schedulers: a reconnect must not make her freeze. */
  reset() {
    this.smoother = new PerformanceSmoother();
    this.speaking = this.thinking = this.listening = false;
    this.utteranceId = null;
  }

  tick(now) {
    const dt = this.#lastNow === null ? 0 : Math.max(0, now - this.#lastNow);
    this.#lastNow = now;

    const c = this.smoother.tick(now, dt);
    this.blink.setRateScale(c.blink_rate_scale);
    this.gaze.setEyeContact(c.eye_contact);

    this.gaze.update(now, dt);
    const shift = this.gaze.consumeShift();
    if (shift) this.blink.onGazeShift(now, shift);

    const lid = this.blink.update(now);
    const breath = this.breath.update(now);
    const drift = this.drift.update(now).map((v) => v * (0.5 + c.head_motion));
    const { eye, head, aimed } = this.gaze;
    const bias = this.#asymmetry;

    return {
      t: now,
      eye_yaw: eye[0],
      eye_pitch: eye[1],
      head_yaw: head[0] + drift[0],
      head_pitch: head[1] + drift[1] + breath * 0.35,
      head_roll: drift[2],
      lid_open: lid,
      brow_left: clamp01(c.brow_activity * (1 - bias)),
      brow_right: clamp01(c.brow_activity * (1 + bias)),
      smile_left: clamp01(c.smile * (1 + bias * 0.5)),
      smile_right: clamp01(c.smile * (1 - bias * 0.5)),
      // The reference also has `jaw`, a stand-in envelope for its previsualiser that says
      // it "should not be ported anywhere". It was not: the mouth belongs to src/mouth.
      breath,
      preset: this.smoother.preset,
      intensity: this.smoother.intensity,
      eye_contact: c.eye_contact,
      gaze_target: this.gaze.target,
      speaking: this.speaking,
      thinking: this.thinking,
      listening: this.listening,
      user_present: this.userPresent,

      // Not in the reference: the same numbers before they were added together, for
      // src/perform, which has to hold her eyes on you while her head moves.
      parts: {
        aim: aimed,
        head,
        drift,
        breath: breath * 0.35,
        blinkStartedAt: this.blink.startedAt,
        asymmetry: bias,
        overrides: this.smoother.overrides,
        transitionS: this.smoother.transitionS,
      },
    };
  }

  #report(text) {
    this.problems.last = text;
    this.#onProblem(text);
  }
}
