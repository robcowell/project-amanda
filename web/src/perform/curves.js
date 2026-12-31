// The face's vocabulary: every animation curve, 0..1, in one place.
//
// ARKit names with the suffixes ICT-FaceKit uses (`_L` is HER left, +x). Two
// differences from Apple's list, both ICT's: `browInnerUp` and `cheekPuff` are
// split left and right, because a one-sided inner brow is most of what makes
// "uncertain" different from "concerned".
//
// A value is the weight of a morph, and the face is their plain sum. `mouthClose` most of
// all: it shuts lips the jaw has parted, by 3.9 cm at 1 whatever the jaw is doing, and
// src/mouth solves p, b and m to a fraction of a millimetre on that understanding.

const pair = (name) => [`${name}_L`, `${name}_R`];

export const EYE_CURVES = [
  ...pair('eyeBlink'), ...pair('eyeSquint'), ...pair('eyeWide'),
  ...pair('eyeLookDown'), ...pair('eyeLookIn'), ...pair('eyeLookOut'), ...pair('eyeLookUp'),
];

export const BROW_CURVES = [...pair('browDown'), ...pair('browInnerUp'), ...pair('browOuterUp')];

export const CHEEK_CURVES = [...pair('cheekPuff'), ...pair('cheekSquint'), ...pair('noseSneer')];

export const MOUTH_CURVES = [
  'jawForward', 'jawLeft', 'jawOpen', 'jawRight',
  'mouthClose', ...pair('mouthDimple'), ...pair('mouthFrown'), 'mouthFunnel', 'mouthLeft',
  ...pair('mouthLowerDown'), ...pair('mouthPress'), 'mouthPucker', 'mouthRight',
  'mouthRollLower', 'mouthRollUpper', 'mouthShrugLower', 'mouthShrugUpper',
  ...pair('mouthSmile'), ...pair('mouthStretch'), ...pair('mouthUpperUp'),
];

/** The tongue is the mouth module's alone: passed through, never part of an expression. */
export const TONGUE_CURVES = ['tongueUp', 'tongueOut'];

/** All 53, in a fixed order, so a mesh can store its morphs as an array. */
export const CURVES = [...EYE_CURVES, ...BROW_CURVES, ...CHEEK_CURVES, ...MOUTH_CURVES];

export const CURVE_INDEX = Object.fromEntries(CURVES.map((name, i) => [name, i]));

/** Where a curve lives: 'eye' | 'brow' | 'cheek' | 'mouth'. */
export const REGION = Object.fromEntries([
  ...EYE_CURVES.map((n) => [n, 'eye']), ...BROW_CURVES.map((n) => [n, 'brow']),
  ...CHEEK_CURVES.map((n) => [n, 'cheek']), ...MOUTH_CURVES.map((n) => [n, 'mouth']),
]);
