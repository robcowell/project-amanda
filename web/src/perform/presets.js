// What each of the twelve presets looks like, as muscles.
//
// Authored at the ceiling (intensity 0.45); `gain` in index.js scales them down from
// there. The rule from the build plan is to start lower than feels necessary, but judge
// that by the face and not by the number, because full strength is not the same size
// everywhere: mouthSmile 1 lifts the corner a whole centimetre, while browInnerUp 1 is
// half of one and browDown 1 barely a third.
//
// `both` is a pair, [left, right] a deliberate one-sidedness. Small natural asymmetry is
// added on top by the composer and does not belong here.
//
//   curves   the face.
//   head     degrees she carries it at, on top of presence: yaw to her left, pitch up,
//            roll her left ear to shoulder. Posture, so intensity does not scale it.
//   fade     how fast the face goes as intensity decays: 1 is proportional. Below 1 a
//            trace survives to rest (she stays warm); above 1 it does not (nobody stays
//            surprised).
//   blink    how long the lids take to come back up, as a multiple.
//   accent   how much of the brow and nod on stressed syllables to let through.

const both = (name, left, right = left) => ({ [`${name}_L`]: left, [`${name}_R`]: right });

export const PRESET_POSES = {
  // Awake and pleasant. Everything else is judged against this.
  neutral_attentive: {
    curves: { ...both('mouthSmile', 0.05), ...both('eyeWide', 0.04) },
    head: { yaw: 0, pitch: 0, roll: 0 }, fade: 0.55, blink: 1, accent: 0.8,
  },

  // Inner brows lifted, the softest of smiles, and the tilt that says "go on".
  listening: {
    curves: {
      ...both('browInnerUp', 0.46), ...both('browOuterUp', 0.06), ...both('eyeWide', 0.12),
      ...both('mouthSmile', 0.18), ...both('cheekSquint', 0.16),
    },
    head: { yaw: 0, pitch: -1.2, roll: 4.0 }, fade: 0.55, blink: 1.05, accent: 0.4,
  },

  // Inward: lids narrowed, one brow drawn down further than the other, and the head turned
  // a little off you with the chin up, weighing it. Not a puzzled face.
  considering: {
    curves: {
      ...both('browDown', 0.62, 0.30), ...both('browOuterUp', 0, 0.16), ...both('eyeSquint', 0.74, 0.62),
      ...both('mouthPress', 0.36),
      mouthRollLower: 0.20, mouthPucker: 0.30,
    },
    head: { yaw: -4.0, pitch: 2.2, roll: -3.0 }, fade: 0.55, blink: 1.35, accent: 0.4,
  },

  // A smile being kept to herself: one corner, a dimple, lips together.
  mildly_amused: {
    curves: {
      ...both('mouthSmile', 0.52, 0.20), ...both('mouthDimple', 0.40, 0.10),
      ...both('mouthPress', 0.24, 0.18), ...both('cheekSquint', 0.40, 0.18),
      ...both('eyeSquint', 0.34, 0.24), ...both('browOuterUp', 0.26, 0.04),
    },
    head: { yaw: 1.5, pitch: -0.5, roll: -2.5 }, fade: 0.6, blink: 1, accent: 0.8,
  },

  // Cheeks and lids carry it; the mouth only agrees.
  warm: {
    curves: {
      ...both('mouthSmile', 0.46), ...both('cheekSquint', 0.56), ...both('eyeSquint', 0.28),
      ...both('browInnerUp', 0.24), ...both('mouthDimple', 0.06),
    },
    head: { yaw: 0, pitch: -0.6, roll: 2.0 }, fade: 0.5, blink: 1.15, accent: 0.9,
  },

  // Inner brows up AND together, the one shape nobody makes on purpose. No smile at all.
  concerned: {
    curves: {
      ...both('browInnerUp', 1.0), ...both('browDown', 0.26), ...both('eyeSquint', 0.22),
      ...both('mouthFrown', 0.36), ...both('mouthPress', 0.24), mouthShrugLower: 0.12,
    },
    head: { yaw: 0, pitch: -2.6, roll: 1.8 }, fade: 0.5, blink: 1.2, accent: 0.5,
  },

  // One side does not agree with the other.
  uncertain: {
    curves: {
      ...both('browOuterUp', 0.60, 0.0), ...both('browInnerUp', 0.50, 0.05),
      ...both('browDown', 0.0, 0.40), ...both('eyeSquint', 0.0, 0.32),
      ...both('mouthDimple', 0.08, 0.52), ...both('mouthPress', 0.12, 0.34),
      ...both('mouthFrown', 0.22, 0.04), mouthRight: 0.10,
    },
    head: { yaw: 2.0, pitch: -0.4, roll: -4.0 }, fade: 0.55, blink: 0.95, accent: 0.5,
  },

  // Both brows down and in, eyes narrowed, nose just crinkled, chin forward: trying to
  // make it out.
  confused: {
    curves: {
      ...both('browDown', 1.0, 0.86), ...both('browInnerUp', 0.10), ...both('eyeSquint', 0.66),
      ...both('noseSneer', 0.20, 0.14), ...both('mouthPress', 0.20), ...both('mouthStretch', 0.04, 0.22),
      mouthClose: 0.022,
    },
    head: { yaw: -2.5, pitch: 2.2, roll: 6.0 }, fade: 0.65, blink: 0.95, accent: 0.4,
  },

  // Everything up and open, and gone again within a breath or two.
  surprised: {
    curves: {
      ...both('browInnerUp', 0.72), ...both('browOuterUp', 0.70), ...both('eyeWide', 0.80),
      jawOpen: 0.065,
    },
    head: { yaw: 0, pitch: 2.0, roll: 0 }, fade: 1.1, blink: 0.8, accent: 0.8,
  },

  // Brows lifted to carry the point, eyes open, chin up and the head a quarter-turn into it.
  // Livelier with the voice than any other.
  explaining: {
    curves: {
      ...both('browOuterUp', 0.74, 0.60), ...both('browInnerUp', 0.12), ...both('eyeWide', 0.34),
      ...both('mouthSmile', 0.10), ...both('cheekSquint', 0.10),
    },
    head: { yaw: 3.2, pitch: 1.8, roll: 1.4 }, fade: 0.55, blink: 1, accent: 1.4,
  },

  // The only one that smiles with the brows up.
  enthusiastic: {
    curves: {
      ...both('mouthSmile', 0.62), ...both('cheekSquint', 0.56), ...both('eyeSquint', 0.14),
      ...both('browOuterUp', 0.50), ...both('browInnerUp', 0.36), ...both('eyeWide', 0.26),
      ...both('mouthUpperUp', 0.14), jawOpen: 0.030,
    },
    head: { yaw: 0, pitch: 1.4, roll: 1.0 }, fade: 0.75, blink: 0.9, accent: 1.2,
  },

  // Level brows set low over open, steady eyes; chin down, square on. Stillness does the rest.
  serious: {
    curves: {
      ...both('browDown', 0.70), ...both('eyeWide', 0.14), ...both('mouthPress', 0.40),
      ...both('mouthFrown', 0.10),
    },
    head: { yaw: 0, pitch: -3.4, roll: 0 }, fade: 0.5, blink: 1.25, accent: 0.6,
  },
};
