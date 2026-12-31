// Randomness, shaped like Python's.
//
// The engine takes a source with two methods, `random()` in [0,1) and
// `getrandbits(k)`, and everything else is derived from those exactly as CPython
// derives it. That is what lets the tests feed this port the raw draws a Python run
// made and demand the same face back.

/** A small, fast, seedable generator (mulberry32, public domain). */
export function createRng(seed = Math.floor(Math.random() * 2 ** 32)) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
  return { random: () => next() / 2 ** 32, getrandbits: (k) => next() >>> (32 - k) };
}

export const uniform = (rng, a, b) => a + (b - a) * rng.random();

const NV_MAGICCONST = (4 * Math.exp(-0.5)) / Math.sqrt(2.0);

/** Kinderman and Monahan's ratio of uniforms, as in `random.normalvariate`. */
export function normalvariate(rng, mu, sigma) {
  for (;;) {
    const u1 = rng.random();
    const u2 = 1.0 - rng.random();
    const z = (NV_MAGICCONST * (u1 - 0.5)) / u2;
    if ((z * z) / 4.0 <= -Math.log(u2)) return mu + z * sigma;
  }
}

export const lognormvariate = (rng, mu, sigma) => Math.exp(normalvariate(rng, mu, sigma));

export function choice(rng, options) {
  const n = options.length;
  const bits = 32 - Math.clz32(n);
  let r = rng.getrandbits(bits);
  while (r >= n) r = rng.getrandbits(bits);
  return options[r];
}

/** `random.choices(options, weights)[0]`. */
export function weightedChoice(rng, options, weights) {
  const cumulative = [];
  let total = 0;
  for (const w of weights) cumulative.push((total += w));
  const x = rng.random() * total;
  for (let i = 0; i < options.length - 1; i++) if (x < cumulative[i]) return options[i];
  return options[options.length - 1];
}
