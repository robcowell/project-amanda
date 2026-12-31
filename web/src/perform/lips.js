// Keeping p, b and m shut whatever she feels.
//
// The mesh is a sum of morphs, so the distance between her lips is a sum too. The mouth
// module has measured it on the real face, at four places from the midline out to the
// corner; this asks the same table a different question: how much of the gap is feeling?

import LIPS from '../mouth/lips.js';

const PAIRS = {
  mouthPress: 'press', mouthLowerDown: 'down', mouthUpperUp: 'up', mouthSmile: 'smile',
  mouthStretch: 'stretch', mouthDimple: 'dimple',
};
const SINGLES = {
  jawOpen: 'jaw', mouthClose: 'close', mouthPucker: 'pucker', mouthFunnel: 'funnel',
  mouthRollLower: 'rollLo', mouthRollUpper: 'rollUp',
};
const PLACES = LIPS.rest.length;
/** What closes the mesh's own rest gap, so that a silent mouth is a shut one. */
export const REST_CLOSE = LIPS.rest[0] / -LIPS.k.close[0];

/** Cheeks are not in the table. A pair of them parts the lips by this much. */
const CHEEK = 0.036;

/** Centimetres these curves add to the rest gap, from the midline outwards. */
export function lipOpening(curves) {
  const at = new Array(PLACES).fill(0);
  for (const name in SINGLES) {
    const v = curves[name];
    if (v) for (let i = 0; i < PLACES; i++) at[i] += LIPS.k[SINGLES[name]][i] * v;
  }
  for (const name in PAIRS) {
    const [l, r] = [curves[`${name}_L`] ?? 0, curves[`${name}_R`] ?? 0];
    if (!l && !r) continue;
    for (let i = 0; i < PLACES; i++) {
      // In the middle both sides pull; towards a corner only that corner's does.
      const out = i / (PLACES - 1);
      at[i] += LIPS.k[PAIRS[name]][i] * ((l + r) / 2 * (1 - out) + Math.max(l, r) * out);
    }
  }
  const cheeks = ((curves.cheekSquint_L ?? 0) + (curves.cheekSquint_R ?? 0)) / 2;
  return at.map((gap) => gap + CHEEK * cheeks);
}

/** How much mouthClose undoes the gap feeling has opened over what was said, if any. */
export function closeBy(curves, said) {
  const before = lipOpening(said);
  return Math.max(0, ...lipOpening(curves).map((gap, i) => (gap - before[i]) / -LIPS.k.close[i]));
}

/** Curves that part the lips, and so give way when the mouth needs to shut. */
export const OPENERS = new Set([
  'jawOpen', 'jawForward', 'mouthFunnel', 'mouthRollUpper', 'mouthShrugUpper',
  'mouthUpperUp_L', 'mouthUpperUp_R', 'mouthLowerDown_L', 'mouthLowerDown_R',
  'noseSneer_L', 'noseSneer_R',
]);
