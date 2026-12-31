// What a blink looks like. When one happens is presence's business alone; this takes the
// onset and shapes the lids: down fast, shut for a moment, up slowly with a long tail.

import { clamp } from './motion.js';

const CLOSE_S = 0.075;
const SHUT_S = 0.028;
const OPEN_S = 0.210;

const closing = (t) => t * t * (3 - 2 * t);
const opening = (t) => (1 - t) ** 2.4 * (1 + 1.4 * t);

export class Blinks {
  #active = []; #lastOnset = null;

  /** Lid closure 0..1 now. `slow` stretches the way back up. */
  update(now, onset, slow) {
    if (onset !== null && onset !== this.#lastOnset) this.#active.push({ onset, slow, sealed: false });
    this.#lastOnset = onset;

    let closure = 0;
    this.#active = this.#active.filter((b) => {
      let t = now - b.onset;
      if (t < 0) return true; // the second of a pair, booked a moment ahead
      const open = OPEN_S * b.slow;
      // At 30 frames a second the shut moment falls between two frames, and a blink that
      // never quite closes reads as a flinch. The first frame past it is held shut.
      if (t >= CLOSE_S && !b.sealed) {
        if (t > 0.5) return false; // the page was hidden; nobody saw it start
        b.sealed = true;
        b.onset = Math.max(b.onset, now - CLOSE_S - SHUT_S);
        t = CLOSE_S;
      }
      if (t < CLOSE_S) closure = Math.max(closure, closing(t / CLOSE_S));
      else if (t < CLOSE_S + SHUT_S) closure = 1;
      else if (t < CLOSE_S + SHUT_S + open) closure = Math.max(closure, opening((t - CLOSE_S - SHUT_S) / open));
      else return false;
      return true;
    });
    return clamp(closure);
  }
}
