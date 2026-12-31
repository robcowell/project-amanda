// Perform: presence and the mouth in, one frame of face out.
//
//     const c = createComposer();
//     c.lookAway();                              // before the first frame
//     ... c.lookUp(now);                         // she notices you
//     const { curves, head, eyes } = c.composeFrame(engine.tick(now), mouthCurves, extras);
//     face.render({ now, curves, head, eyes });
//
// Out: ARKit curves 0..1; degrees, yaw towards HER LEFT, pitch up, roll her left ear to
// shoulder; eyes relative to the head. The head rotates yaw, then pitch, then roll (three's
// 'YXZ'). The eyeLook* curves carry the lids after the eyes, for a renderer that is a plain sum
// of morphs. src/face works its lids out from `eyes` and ignores them, which is fine too: one or
// the other, never both.
//
// extras, all optional:
//     typing          true while the user is typing: she waits as if they were speaking
//     accent          { brow, nod } 0..1 on a stressed syllable: track.accent(ms) from src/mouth
//     closure         0..1, the mouth is making p, b or m: track.closure(ms). Worked out from the
//                     curves if absent
//     viewer          [x, y, z] cm from her eyes at rest to the camera: face.viewer
//
// mouthCurves may also carry tongueUp and tongueOut, which nothing here touches.
//
// It has memory: things ease at their own speeds, a blink has a shape. Time is `state.t`.

import { PRESET_SHAPES } from '../presence/smoothing.js';
import { Blinks } from './blink.js';
import { CURVES, REGION, TONGUE_CURVES } from './curves.js';
import { eyesFor } from './gaze.js';
import { OPENERS, REST_CLOSE, closeBy, lipOpening } from './lips.js';
import { Spring, clamp, minJerk, smoothstep, toward } from './motion.js';
import { PRESET_POSES } from './presets.js';

export { CURVES } from './curves.js';
export { PRESET_POSES } from './presets.js';

/** A ceiling, not a target. The director is asked for restraint; this is the backstop. */
export const MAX_INTENSITY = 0.45;

/** Presence's own degree or two was "much improved but too subtle" (Rob, from 1, 2 and 3). */
export const HEAD_MOTION_SCALE = 2.5;

/** The share of a glance the head ends up taking, so gaze = eye-in-head x (1 + this). */
const HEAD_SHARE = 0.34 * HEAD_MOTION_SCALE;

/** Where src/face puts its camera, `face.viewer`: a long lens, just above her eyes. */
export const VIEWER = [0, 2, 173];

// Eye contact while she talks. Presence glances away for seconds at a time, which is right for
// somebody sitting there and wrong for a face that fills the phone and is telling you something.
// So here a glance is cut short, and there is none as she begins or as a phrase lands.
const TALK = {
  opening: 1.4,        // s on you before the first glance
  away: [0.45, 0.90],  // s a glance may last
  least: 0.35,         // s it is given even so: shorter is a twitch
  patience: 0.7,       // s it may be put off and still be the same glance
  between: 1.1,        // s on you before the next
  landing: 0.45,       // how strong an accent marks the last word of a phrase
};
// Shares per second: eyes snap, and the head is brought back as unhurriedly as it went.
const EYES_BACK = 22;
const HEAD_BACK = 5;

// Seconds for a region to arrive and to let go. Brows are quick and leave quickly; a smile
// grows and lingers. All of it moving together is what makes an expression a mask.
const TEMPO = {
  brow: { on: 0.22, off: 0.55 },
  eye: { on: 0.18, off: 0.45 },
  cheek: { on: 0.40, off: 0.80 },
  mouth: { on: 0.34, off: 0.95 },
};
const HEAD_TIME = 0.75;

// Degrees of eye that take a lid all the way through its look curve. The upper lid travels
// with the iris going down and gives up a little of it going up: 0.77 cm and 0.39 cm on a
// 1.70 cm eyeball.
const LID = { down: 27, up: 20, side: 34 };

const NOD_DEGREES = 1.5;
const ACCENT_BROW = { browOuterUp_L: 0.16, browOuterUp_R: 0.16, browInnerUp_L: 0.12, browInnerUp_R: 0.12 };

// Where she is before she has noticed you: down and to one side, thinking of something else.
const AWAY = { gaze: { yaw: 9, pitch: -21 }, head: { yaw: 4, pitch: -7, roll: 2 } };

const sided = (name) => name.endsWith('_L') || name.endsWith('_R');
const other = (name) => name.slice(0, -1) + (name.endsWith('L') ? 'R' : 'L');
/** Two reasons to use a muscle do not add up past its end. */
const union = (a, b) => a + b - a * b;

/** How strongly a preset shows, given presence's decaying intensity. */
export const gainFor = (preset, intensity) =>
  (clamp(intensity, 0, MAX_INTENSITY) / MAX_INTENSITY) ** PRESET_POSES[preset].fade;

export function createComposer({ viewer = VIEWER } = {}) {
  const muscles = Object.fromEntries(CURVES.map((name) => [name, new Spring()]));
  const posture = { yaw: new Spring(), pitch: new Spring(), roll: new Spring() };
  const headAt = { yaw: new Spring(), pitch: new Spring(), roll: new Spring() };
  const accentAt = { brow: new Spring(), nod: new Spring() };
  const blinks = new Blinks();

  let last = null;
  let attention = 0; // 0..1, somebody is speaking or typing to her
  let thinking = 0;
  let talking = 0;
  let attendedSince = null;
  let nodAt = -Infinity;
  let away = false; // still looking down
  let lookedUpAt = -Infinity;
  const contact = createContact();

  function composeFrame(state, mouthCurves = null, extras = {}) {
    const now = state.t;
    const first = last === null;
    const dt = first ? 0 : Math.max(0, now - last);
    last = now;
    const { parts } = state;

    // -- What is going on ------------------------------------------------ //

    const attending = state.listening || Boolean(extras.typing);
    if (away && (state.user_present || state.speaking || state.thinking || attending)) lookUp(now);
    if (attending) attendedSince ??= now;
    else if (attendedSince !== null) {
      // One small nod when they have finished, if they said something. It marks that she
      // took it in; nodding all the way through would be a listening loop.
      if (now - attendedSince > 1.2) nodAt = now + 0.12;
      attendedSince = null;
    }
    attention += ((attending ? 1 : 0) - attention) * toward(dt, 0.30);
    thinking += ((state.thinking ? 1 : 0) - thinking) * toward(dt, 0.35);

    const sinceLookUp = away ? -1 : now - lookedUpAt;
    const settled = away ? 0 : minJerk((sinceLookUp - 0.05) / 0.85);
    const eyesUp = away ? 0 : minJerk(sinceLookUp / 0.11);

    // -- The expression -------------------------------------------------- //

    const target = expression(state, sinceLookUp);
    const pace = clamp(parts.transitionS / 0.45, 0.4, 2);
    for (const name of CURVES) {
      const muscle = muscles[name];
      const want = target[name] ?? 0;
      if (first) { muscle.set(want); continue; }
      const tempo = TEMPO[REGION[name]];
      muscle.to(want, dt, (want > muscle.value ? tempo.on : tempo.off) * pace);
    }

    // -- The mouth's own business, and the lips shutting ------------------ //

    const curves = {};
    const mouth = mouthCurves ?? {};
    let speech = 0;
    for (const name in mouth) if (REGION[name] !== 'eye') speech = Math.max(speech, mouth[name]);
    const talkingNow = state.speaking || speech > 0.02;
    talking += ((talkingNow ? 1 : 0) - talking) * toward(dt, talkingNow ? 0.03 : 0.25);

    // Shut means the mouth module's own curves leave no gap; between words counts too.
    const shut = talking * (extras.closure ?? 1 - smoothstep(0.02, 0.30, Math.max(...lipOpening(mouth))));
    const rounded = clamp((mouth.mouthPucker ?? 0) + (mouth.mouthFunnel ?? 0));
    for (const name of CURVES) {
      let felt = muscles[name].value;
      if (REGION[name] === 'mouth' || REGION[name] === 'cheek') {
        if (OPENERS.has(name)) felt *= 1 - Math.max(shut, 0.5 * talking);
        // A smile cannot hold its width through "oo", nor a pout through anything.
        else if (/Smile|Dimple|Stretch/.test(name)) felt *= 1 - 0.65 * rounded * talking;
        else if (/Pucker|Press|Roll|Shrug|Frown/.test(name)) felt *= 1 - 0.6 * talking;
      }
      const said = REGION[name] === 'eye' ? 0 : clamp(mouth[name] ?? 0);
      curves[name] = clamp(union(felt, said));
    }
    // Silent, nobody else shuts them; the mouth module does it for itself while she talks.
    curves.mouthClose = clamp(curves.mouthClose + REST_CLOSE * (1 - talking));
    // Whatever little the feeling still parts them by, press it back out.
    if (shut > 0) curves.mouthClose = clamp(curves.mouthClose + closeBy(curves, mouth) * shut);

    for (const name of TONGUE_CURVES) curves[name] = clamp(mouth[name] ?? 0);

    // -- Accents ---------------------------------------------------------- //

    const accentScale = PRESET_POSES[state.preset].accent;
    const brow = accentAt.brow.to(clamp(extras.accent?.brow ?? 0), dt, 0.09) * accentScale;
    const nod = accentAt.nod.to(clamp(extras.accent?.nod ?? 0), dt, 0.13) * accentScale;
    for (const name in ACCENT_BROW) curves[name] = clamp(union(curves[name], ACCENT_BROW[name] * brow));

    // -- Eye contact ------------------------------------------------------- //

    const landing = Math.max(extras.accent?.nod ?? 0, extras.accent?.brow ?? 0) > TALK.landing;
    const kept = contact.update(now, dt, state, mouthCurves !== null && speech <= 0.02, landing);
    // Having found you she stays with you, whatever presence would have glanced at next.
    const found = 1 - smoothstep(2.4, 3.4, sinceLookUp);
    const headHeld = Math.max(found, kept.head);
    const eyesHeld = Math.max(found, kept.eyes);

    // -- Head ------------------------------------------------------------- //

    // Thinking stills her: the wander stops, and the head is slow to follow the eyes.
    const wander = 1 - 0.7 * thinking;
    const pose = PRESET_POSES[state.preset].head;
    const lean = attention * (state.preset === 'listening' ? 0 : 0.6);
    const attentive = PRESET_POSES.listening.head;
    const acknowledged = Math.sin(Math.PI * clamp((now - nodAt) / 0.55)) ** 2;
    const goal = {
      yaw: -HEAD_MOTION_SCALE * (parts.head[0] * (1 - headHeld) + parts.drift[0] * wander),
      pitch: HEAD_MOTION_SCALE * (parts.head[1] * (1 - headHeld) + (parts.drift[1] + parts.breath) * wander),
      roll: -HEAD_MOTION_SCALE * parts.drift[2] * wander,
    };
    const head = {};
    for (const axis of ['yaw', 'pitch', 'roll']) {
      const held = pose[axis] + (attentive[axis] - pose[axis]) * lean;
      const moving = goal[axis] * settled + AWAY.head[axis] * (1 - settled);
      if (first) { posture[axis].set(held); headAt[axis].set(moving); }
      // The spring takes the snap out of presence's exponential: a head has weight, so it
      // sets off after the eyes rather than with them.
      head[axis] = posture[axis].to(held, dt, HEAD_TIME) * settled + headAt[axis].to(moving, dt, 0.16 + 1.1 * thinking);
    }
    head.pitch -= NOD_DEGREES * (nod + acknowledged);

    // -- Eyes ------------------------------------------------------------- //

    // Presence's glance is tuned as an angle in the head, which then follows by HEAD_SHARE.
    // Its fidgets are not: those are small wanderings about the point she is looking at.
    const fidget = [state.eye_yaw - parts.aim[0], state.eye_pitch - parts.aim[1]];
    const aim = parts.aim.map((v) => v * (1 + HEAD_SHARE) * (1 - eyesHeld));
    const gaze = {
      yaw: -(aim[0] + fidget[0]) * eyesUp + AWAY.gaze.yaw * (1 - eyesUp),
      pitch: (aim[1] + fidget[1]) * eyesUp + AWAY.gaze.pitch * (1 - eyesUp),
    };
    const eyes = eyesFor(gaze, head, extras.viewer ?? viewer);
    eyes.yaw = clamp(eyes.yaw, -35, 35);
    eyes.pitch = clamp(eyes.pitch, -30, 24);

    // -- Lids -------------------------------------------------------------- //

    const blink = blinks.update(now, parts.blinkStartedAt, PRESET_POSES[state.preset].blink);
    lids(curves, eyes, blink);

    return { curves, head, eyes };
  }

  /** What her face would settle on if nothing moved again. */
  function expression(state, sinceLookUp) {
    const { preset, intensity, parts } = state;
    const target = {};
    const add = (curves, amount) => {
      for (const name in curves) {
        let value = curves[name] * amount;
        // Presence's own left-right bias, on the shapes meant to be even.
        if (sided(name) && curves[name] === curves[other(name)]) {
          const side = name.endsWith('_L') ? 1 : -1;
          value *= 1 + side * 0.6 * parts.asymmetry * (REGION[name] === 'brow' ? -1 : 1);
        }
        target[name] = union(target[name] ?? 0, value);
      }
    };

    const gain = gainFor(preset, intensity);
    const softening = sinceLookUp < 0 ? 0
      : smoothstep(0.45, 1.3, sinceLookUp) * (1 - smoothstep(3.5, 8, sinceLookUp));
    const attentive = preset === 'listening' ? 0 : 0.5 * attention;
    // An expression made for one moment gives way to it rather than piling on top.
    add(PRESET_POSES[preset].curves, gain * (1 - 0.5 * Math.max(softening, attentive)));
    if (softening > 0) add(PRESET_POSES.warm.curves, 0.75 * softening);
    if (attentive > 0) add(PRESET_POSES.listening.curves, attentive);

    // The director may ask for more or less smile or brow than the preset has. Only the
    // difference counts, or the preset would be paid twice.
    const scale = intensity / 0.30;
    const { smile, brow_activity: brow } = parts.overrides;
    if (smile != null) shift(target, 'mouthSmile', smile - PRESET_SHAPES[preset].smile * scale);
    if (brow != null) shift(target, 'browOuterUp', brow - PRESET_SHAPES[preset].brow_activity * scale);
    return target;
  }

  function lookAway() { away = true; }

  /** She notices you: eyes first, then the head comes up, then she softens. */
  function lookUp(now) {
    if (!away) return;
    away = false;
    lookedUpAt = now;
  }

  return { composeFrame, lookAway, lookUp };
}

/** How firmly she is held on you while she talks, 0..1, for the eyes and the head. */
function createContact() {
  let speakingSince = null;
  let glanceAt = null;  // when the glance now being allowed began
  let backAt = -Infinity;
  let quietSince = null;
  let sent = false;     // the glance presence is on has had its time
  let seen = 'user';
  let turnedAt = 0;     // when presence last chose somewhere to look
  const kept = { eyes: 0, head: 0 };

  const release = () => { glanceAt = null; };
  function update(now, dt, state, quiet, landing) {
    const target = state.gaze_target;
    if (!state.speaking) {
      speakingSince = quietSince = null;
      release();
      sent = false;
    } else {
      if (speakingSince === null) { speakingSince = now; backAt = -Infinity; }
      quietSince = quiet ? quietSince ?? now : null;
      const paused = quietSince !== null && now - quietSince > 0.10;
      const busy = landing || paused || now - speakingSince < TALK.opening;
      if (target !== seen) { sent = false; turnedAt = now; } // somewhere new: may be allowed
      if (target === 'user') {
        if (glanceAt !== null) { release(); backAt = now; }
      } else if (glanceAt !== null) {
        // Drawn from the moment it began, so the same talk is the same talk again.
        const draw = Math.abs(Math.sin(glanceAt * 127.1) * 43758.5) % 1;
        const long = TALK.away[0] + (TALK.away[1] - TALK.away[0]) * draw;
        if (now - glanceAt > (busy ? TALK.least : long)) { release(); backAt = now; sent = true; }
      } else if (!sent) {
        if (now - turnedAt > TALK.patience) sent = true;
        else if (!busy && now - backAt > TALK.between) glanceAt = now;
      }
    }
    seen = target;
    const hold = state.speaking && glanceAt === null ? 1 : 0;
    kept.eyes += (hold - kept.eyes) * toward(dt, 1 / EYES_BACK);
    kept.head += (hold - kept.head) * toward(dt, 1 / HEAD_BACK);
    return kept;
  }
  return { update };
}

function shift(target, name, by) {
  for (const key of [`${name}_L`, `${name}_R`]) {
    target[key] = clamp((target[key] ?? 0) + clamp(by, -0.3, 0.3), 0, 0.6);
  }
}

/** Lids ride on the eyes, and a blink overrides everything that would hold them apart. */
function lids(curves, eyes, blink) {
  const open = 1 - blink;
  const down = clamp(-eyes.pitch / LID.down);
  const up = clamp(eyes.pitch / LID.up);
  const left = clamp(eyes.yaw / LID.side);
  const right = clamp(-eyes.yaw / LID.side);
  for (const side of ['L', 'R']) {
    curves[`eyeLookDown_${side}`] = down * open;
    curves[`eyeLookUp_${side}`] = up * open;
    curves[`eyeWide_${side}`] *= open * (1 - 0.8 * down);
    curves[`eyeSquint_${side}`] *= 1 - 0.7 * blink;
    curves[`eyeBlink_${side}`] = blink;
    // The rest of the face notices, barely: the brow dips and the cheek firms.
    curves[`browDown_${side}`] = union(curves[`browDown_${side}`], 0.07 * blink);
    curves[`cheekSquint_${side}`] = union(curves[`cheekSquint_${side}`], 0.09 * blink);
  }
  curves.eyeLookOut_L = curves.eyeLookIn_R = left * open;
  curves.eyeLookOut_R = curves.eyeLookIn_L = right * open;
}

// One face per page is the usual case.
const only = createComposer();
export const composeFrame = only.composeFrame;
export const lookAway = only.lookAway;
export const lookUp = only.lookUp;
