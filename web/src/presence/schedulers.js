// The four idle subsystems, ported from amanda/presence/schedulers.py.
//
// Every constant has its counterpart there, and the reasoning lives there too. This
// file's job is to be a faithful port, not an improvement: what the browser does
// differently belongs in src/perform.

import { lognormvariate, uniform, weightedChoice } from './random.js';

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Where each target sits: degrees of [yaw, pitch] from straight ahead. */
export const GAZE_ANGLES = {
  user: [0, 0],
  slightly_left: [-11, 1],
  slightly_right: [11, 1],
  down: [-2, -9],
  distant: [4, 3],
  object_of_interest: [-16, -4],
};

// Insertion order matters: it is the order weightedChoice walks.
const IDLE_TARGET_WEIGHTS = { slightly_left: 1.0, slightly_right: 1.0, down: 0.7, distant: 1.3 };

/** A right-skewed interval within [low, high]; flat ones are a visible rhythm. */
function lognormalIn(rng, [low, high]) {
  const span = high - low;
  const mu = Math.log(span * 0.42);
  for (let i = 0; i < 8; i++) {
    const value = low + lognormvariate(rng, mu, 0.55);
    if (value <= high) return value;
  }
  return low + span * 0.5;
}

const easeOut = (t) => { t = clamp(t, 0, 1); return 1 - (1 - t) * (1 - t); };
const easeInOut = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

function approach(current, goal, rate) {
  const factor = 1 - Math.exp(-Math.max(0, rate));
  return [
    current[0] + (goal[0] - current[0]) * factor,
    current[1] + (goal[1] - current[1]) * factor,
  ];
}

export class BlinkScheduler {
  intervalRange = [4.0, 9.0];
  closeMs = 62;
  openMs = 118;
  doubleBlinkProbability = 0.12;
  saccadeBlinkProbability = 0.10;

  #rng; #nextAt = 0; #startedAt = null; #queued = 0; #rateScale = 1; #started = false;

  constructor(rng) { this.#rng = rng; }

  /** When the current blink began, or null. The performer shapes the lids from this. */
  get startedAt() { return this.#startedAt; }

  /** Above 1 means longer gaps: less blinking, more concentration. */
  setRateScale(scale) { this.#rateScale = clamp(scale, 0.25, 4.0); }

  onGazeShift(now, magnitudeDeg) {
    if (magnitudeDeg < 6 || this.#startedAt !== null) return;
    if (this.#rng.random() < this.saccadeBlinkProbability) this.#startedAt = now;
  }

  /** Lid openness: 1 open, 0 closed. */
  update(now) {
    if (!this.#started) { this.#started = true; this.#schedule(now); }

    if (this.#startedAt === null && now >= this.#nextAt) {
      if (this.#rng.random() < this.doubleBlinkProbability) this.#queued = 1;
      this.#startedAt = now;
    }
    if (this.#startedAt === null) return 1;

    const elapsedMs = (now - this.#startedAt) * 1000;
    if (elapsedMs < this.closeMs) return 1 - easeOut(elapsedMs / this.closeMs);
    if (elapsedMs < this.closeMs + this.openMs) return easeOut((elapsedMs - this.closeMs) / this.openMs);

    this.#startedAt = null;
    if (this.#queued) {
      this.#queued -= 1;
      this.#startedAt = now + 0.04;
    } else {
      this.#schedule(now);
    }
    return 1;
  }

  #schedule(now) {
    this.#nextAt = now + lognormalIn(this.#rng, this.intervalRange) * this.#rateScale;
  }
}

export class GazeScheduler {
  shiftInterval = [1.2, 4.5];
  saccadeInterval = [0.35, 1.6];
  saccadeAmplitude = 1.4;
  eyeSpeed = 22;
  headFollow = 0.34;
  headSpeed = 3.2;

  target = 'user';
  eyeContact = 0.7;
  eye = [0, 0];
  head = [0, 0];
  /** The part of `eye` that is the target alone, without the micro-saccades. */
  aimed = [0, 0];

  #rng; #aim = [0, 0]; #offset = [0, 0]; #nextShiftAt = 0; #nextSaccadeAt = 0;
  #lastShift = 0; #started = false;

  constructor(rng) { this.#rng = rng; }

  #start(now) {
    this.#started = true;
    this.#aim = GAZE_ANGLES[this.target];
    this.eye = this.aimed = this.#aim;
    this.#nextShiftAt = now + lognormalIn(this.#rng, this.shiftInterval);
    this.#nextSaccadeAt = now + lognormalIn(this.#rng, this.saccadeInterval);
  }

  /** Honour a request, then resume self-scheduling. holdMs 0 is "until told otherwise". */
  command(now, target, holdMs) {
    this.#setTarget(target);
    this.#nextShiftAt = now + (holdMs ? holdMs / 1000 : this.#drawHold());
  }

  setEyeContact(fraction) { this.eyeContact = clamp(fraction, 0, 1); }

  update(now, dt) {
    if (!this.#started) this.#start(now);

    if (now >= this.#nextShiftAt) {
      this.#setTarget(this.#chooseTarget());
      this.#nextShiftAt = now + this.#drawHold();
    }
    if (now >= this.#nextSaccadeAt) {
      const amp = this.saccadeAmplitude;
      this.#offset = [uniform(this.#rng, -amp, amp), uniform(this.#rng, -amp * 0.6, amp * 0.6)];
      this.#nextSaccadeAt = now + lognormalIn(this.#rng, this.saccadeInterval);
    }

    const goal = [this.#aim[0] + this.#offset[0], this.#aim[1] + this.#offset[1]];
    this.eye = approach(this.eye, goal, this.eyeSpeed * dt);
    this.aimed = approach(this.aimed, this.#aim, this.eyeSpeed * dt);
    const headGoal = [this.eye[0] * this.headFollow, this.eye[1] * this.headFollow];
    this.head = approach(this.head, headGoal, this.headSpeed * dt);
  }

  /** One-shot: as a level, every frame after a saccade looked like a fresh shift. */
  consumeShift() {
    const magnitude = this.#lastShift;
    this.#lastShift = 0;
    return magnitude;
  }

  #setTarget(target) {
    const previous = GAZE_ANGLES[this.target];
    this.target = target;
    this.#aim = GAZE_ANGLES[target];
    this.#lastShift = Math.hypot(previous[0] - this.#aim[0], previous[1] - this.#aim[1]);
  }

  #drawHold() {
    const base = lognormalIn(this.#rng, this.shiftInterval);
    return this.target === 'user'
      ? base * (1.0 + 1.6 * this.eyeContact)
      : base * (1.3 - 0.5 * this.eyeContact);
  }

  #chooseTarget() {
    const weights = { ...IDLE_TARGET_WEIGHTS };
    const totalIdle = Object.values(weights).reduce((a, b) => a + b, 0);
    weights.user = totalIdle * (0.5 + this.eyeContact);
    delete weights[this.target];
    return weightedChoice(this.#rng, Object.keys(weights), Object.values(weights));
  }
}

export class BreathScheduler {
  period = 4.2;
  periodJitter = 0.5;
  inhaleFraction = 0.38;

  #rng; #cycleStarted = 0; #currentPeriod = 4.2; #started = false;

  constructor(rng) { this.#rng = rng; }

  /** 0 empty to 1 full. */
  update(now) {
    if (!this.#started) { this.#started = true; this.#begin(now); }
    let phase = (now - this.#cycleStarted) / this.#currentPeriod;
    if (phase >= 1) { this.#begin(now); phase = 0; }
    if (phase < this.inhaleFraction) return easeInOut(phase / this.inhaleFraction);
    return 1 - easeInOut((phase - this.inhaleFraction) / (1 - this.inhaleFraction));
  }

  #begin(now) {
    this.#cycleStarted = now;
    this.#currentPeriod = this.period + uniform(this.#rng, -this.periodJitter, this.periodJitter);
  }
}

/** Three sines in irrational ratios, so the sum never repeats. */
export class DriftScheduler {
  amplitude = 1.2;

  #rng; #phases = null; #rates = null;

  constructor(rng) { this.#rng = rng; }

  /** [yaw, pitch, roll] offsets in degrees. */
  update(now) {
    if (!this.#phases) {
      this.#phases = [0, 1, 2].map(() => uniform(this.#rng, 0, TAU));
      const base = uniform(this.#rng, 0.055, 0.085);
      this.#rates = [base, base * Math.sqrt(2), base * Math.sqrt(5)];
    }
    const [a, b, c] = this.#rates.map((rate, i) => Math.sin(now * TAU * rate + this.#phases[i]));
    return [
      this.amplitude * (a * 0.6 + c * 0.4),
      this.amplitude * 0.7 * (b * 0.7 + a * 0.3),
      this.amplitude * 0.7 * c,
    ];
  }
}
