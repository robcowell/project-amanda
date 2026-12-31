// Movement that behaves the same at 30 frames a second as at 120.

export const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));

export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Minimum jerk: how a limb, or a head, gets from one place to another. */
export const minJerk = (t) => { t = clamp(t); return t * t * t * (10 - 15 * t + 6 * t * t); };

/** The fraction of the way to go in `dt`, given a time constant. */
export const toward = (dt, tau) => 1 - Math.exp(-dt / tau);

/**
 * A critically damped spring: starts gently, arrives without overshoot. Exact for a
 * constant target, so the step size does not change the path. `time` is roughly how long
 * it takes to cover two thirds of the distance.
 */
export class Spring {
  value; velocity = 0;
  constructor(value = 0) { this.value = value; }
  to(target, dt, time) {
    const w = 2 / time;
    const e = Math.exp(-w * dt);
    const gap = this.value - target;
    const k = this.velocity + w * gap;
    this.value = target + (gap + k * dt) * e;
    this.velocity = (this.velocity - w * k * dt) * e;
    return this.value;
  }
  set(value) { this.value = value; this.velocity = 0; }
}
