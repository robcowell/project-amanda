// Emotional inertia, ported from amanda/performance/{schema,smoothing}.py: transition,
// hysteresis and decay. She must not snap from concerned to happy because the next
// sentence contains a joke.

/** Shapes are authored at this intensity and scale linearly from it. */
export const REFERENCE_INTENSITY = 0.30;

const shape = (eye_contact, head_motion, brow_activity, smile, blink_rate_scale) =>
  ({ eye_contact, head_motion, brow_activity, smile, blink_rate_scale });

export const PRESET_SHAPES = {
  neutral_attentive: shape(0.55, 0.10, 0.05, 0.02, 1.00),
  listening: shape(0.80, 0.12, 0.08, 0.04, 1.00),
  considering: shape(0.25, 0.06, 0.10, 0.01, 1.35),
  mildly_amused: shape(0.62, 0.14, 0.10, 0.18, 0.95),
  warm: shape(0.62, 0.12, 0.07, 0.12, 1.00),
  concerned: shape(0.66, 0.08, 0.20, 0.00, 1.10),
  uncertain: shape(0.40, 0.10, 0.14, 0.03, 0.95),
  confused: shape(0.48, 0.16, 0.24, 0.02, 0.90),
  surprised: shape(0.75, 0.10, 0.34, 0.05, 0.70),
  explaining: shape(0.58, 0.20, 0.10, 0.05, 1.05),
  enthusiastic: shape(0.68, 0.26, 0.16, 0.24, 0.90),
  serious: shape(0.70, 0.07, 0.06, 0.00, 1.25),
};

const CHANNELS = ['eye_contact', 'head_motion', 'brow_activity', 'smile', 'blink_rate_scale'];
const OVERRIDABLE = ['eye_contact', 'head_motion', 'brow_activity', 'smile'];

export class PerformanceSmoother {
  minHoldMs = 900;
  hysteresis = 0.12;
  decayPerSecond = 0.35;
  restingIntensity = 0.10;

  preset = 'neutral_attentive';
  intensity = 0.10;
  /** Directions refused by hysteresis. A high count means the director is flapping. */
  refused = 0;
  /** Explicit per-region coefficients from the last accepted direction. */
  overrides = {};

  /** How quickly the last accepted direction asked to land. */
  transitionS = 0.45;

  #targetIntensity = 0.10;
  #changedAt = -Infinity;
  #current = this.#resolveTargets();

  /** Accept or refuse a direction. Only preset changes can be refused: only they flap. */
  apply(update, now) {
    if (update.preset !== this.preset) {
      if (!this.#mayChange(update, now)) { this.refused += 1; return false; }
      this.preset = update.preset;
      this.#changedAt = now;
    }
    this.#targetIntensity = update.intensity;
    this.transitionS = Math.max(0.001, update.transition_ms / 1000);
    this.overrides = {};
    for (const name of OVERRIDABLE) if (update[name] != null) this.overrides[name] = update[name];
    return true;
  }

  tick(now, dt) {
    if (dt > 0) {
      const decay = Math.exp(-this.decayPerSecond * dt);
      this.#targetIntensity =
        this.restingIntensity + (this.#targetIntensity - this.restingIntensity) * decay;
      const factor = 1 - Math.exp(-dt / (this.transitionS / 3));
      this.intensity += (this.#targetIntensity - this.intensity) * factor;
      const targets = this.#resolveTargets();
      for (const name of CHANNELS) {
        this.#current[name] += (targets[name] - this.#current[name]) * factor;
      }
    }
    return this.#current;
  }

  // Against the intensity last asked for, not the smoothed one, which lags near rest for
  // exactly the window the hold covers.
  #mayChange(update, now) {
    if ((now - this.#changedAt) * 1000 >= this.minHoldMs) return true;
    return update.intensity >= this.#targetIntensity + this.hysteresis;
  }

  #resolveTargets() {
    const s = PRESET_SHAPES[this.preset];
    const gain = this.intensity / REFERENCE_INTENSITY;
    return {
      ...s,
      brow_activity: Math.min(1, s.brow_activity * gain),
      smile: Math.min(1, s.smile * gain),
      ...this.overrides,
    };
  }
}
