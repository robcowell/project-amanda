import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PRESETS, PresenceEngine } from '../src/presence/index.js';
import { CURVES, PRESET_POSES, VIEWER, createComposer, gainFor } from '../src/perform/index.js';
import { gazeError } from '../src/perform/gaze.js';
import { buildTrack } from '../src/mouth/track.js';
import { phonesFor, timePhones } from '../src/mouth/index.js';
import { event, play, still } from '../tools/presence/frames.mjs';

// Sixty-eight points of the ICT mesh and how each curve moves them: enough face to
// measure on, without loading one.
const mesh = JSON.parse(readFileSync(new URL('./perform-landmarks.json', import.meta.url)));

function landmarks(curves) {
  const points = mesh.rest.map((p) => [...p]);
  for (const name in curves) {
    if (!curves[name]) continue;
    for (const [i, x, y, z] of mesh.curves[name]) {
      points[i][0] += x * curves[name]; points[i][1] += y * curves[name]; points[i][2] += z * curves[name];
    }
  }
  return points;
}
/** Widest gap between the inner lips beyond the mesh's own rest gap, in cm. */
const lipGap = (curves) => {
  const at = (p) => [[62, 66], [63, 65], [61, 67]].map(([a, b]) => p[a][1] - p[b][1]);
  const rest = at(mesh.rest);
  return Math.max(...at(landmarks(curves)).map((g, i) => g - rest[i]));
};

const range = (from, to, step) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
const perf = (preset, intensity, more = {}) => event('performance.update', { preset, intensity, ...more });

test('curves: the list, the mesh and the presets agree', () => {
  assert.equal(CURVES.length, 53);
  assert.deepEqual([...CURVES].sort(), Object.keys(mesh.curves).sort());
  assert.deepEqual(Object.keys(PRESET_POSES), PRESETS);
  for (const [preset, { curves }] of Object.entries(PRESET_POSES)) {
    for (const [name, value] of Object.entries(curves)) {
      assert.ok(CURVES.includes(name), `${preset}: ${name}`);
      assert.ok(value >= 0 && value <= 1);
      assert.ok(!/eyeBlink|eyeLook/.test(name), 'blinks and gaze are not an expression');
    }
  }
});

test('every preset is a different face from every other, even at rest', () => {
  // Distance in mm over brows, lids and mouth, head pose aside, at three intensities.
  const face = (preset, intensity) => landmarks(still(preset, intensity).curves).slice(17);
  for (const [intensity, least] of [[0.45, 4], [0.30, 3], [0.14, 1.5]]) {
    let nearest = Infinity;
    let which;
    for (const a of PRESETS) for (const b of PRESETS) {
      if (a >= b) continue;
      const [p, q] = [face(a, intensity), face(b, intensity)];
      const d = 10 * Math.sqrt(p.reduce((s, v, i) => s + v.reduce((t, c, k) => t + (c - q[i][k]) ** 2, 0), 0));
      if (d < nearest) { nearest = d; which = `${a} / ${b}`; }
    }
    console.log(`  intensity ${intensity}: nearest pair ${which}, ${nearest.toFixed(1)} mm`);
    assert.ok(nearest > least, `${which} are ${nearest.toFixed(1)} mm apart at ${intensity}`);
  }
});

test('the ceiling holds, and expressions fade at the pace of their kind', () => {
  assert.deepEqual(still('enthusiastic', 1).curves, still('enthusiastic', 0.45).curves);
  assert.equal(gainFor('warm', 0.45), 1);
  assert.ok(gainFor('warm', 0.10) > 0.4, 'a trace of warmth survives to rest');
  assert.ok(gainFor('surprised', 0.10) < 0.2, 'nobody stays surprised');
});

test('emotion never stops the lips closing on p, b and m', () => {
  // Three ways of making the same closure, since the mouth module may choose any.
  const closures = [
    { jawOpen: 0.10, mouthClose: 0.10, mouthPress_L: 0.3, mouthPress_R: 0.3 },
    { jawOpen: 0.0, mouthPress_L: 0.6, mouthPress_R: 0.6, mouthRollLower: 0.3 },
    { jawOpen: 0.03, mouthClose: 0.02, mouthRollLower: 0.2, mouthRollUpper: 0.15 },
  ];
  for (const preset of PRESETS) {
    const engine = new PresenceEngine({ seed: 5 });
    const composer = createComposer();
    engine.handle(perf(preset, 0.45), 0);
    engine.handle(event('speech.started', { utterance_id: 'u' }), 0);
    for (let i = 0; i < 180; i++) {
      // An open vowel five frames, a closure four, over and over.
      const shut = i % 9 >= 5;
      const mouth = shut ? closures[Math.floor(i / 9) % 3] : { jawOpen: 0.22, mouthLowerDown_L: 0.2, mouthLowerDown_R: 0.2 };
      const { curves } = composer.composeFrame(engine.tick(i / 60), mouth);
      if (shut && i > 20) {
        assert.ok(lipGap(curves) <= Math.max(0, lipGap(mouth)) + 0.01,
          `${preset}: ${lipGap(curves).toFixed(3)} cm at frame ${i}, ${lipGap(mouth).toFixed(3)} without feeling`);
      } else if (i > 20) {
        assert.ok(curves.jawOpen >= 0.21, 'and leaves an open vowel open');
      }
    }
  }
});

test('and on the words the mouth module really says', () => {
  const track = buildTrack(timePhones(phonesFor('Maybe my mum bought a big pump, but Bob popped up.')));
  const middle = (g) => (g.t0 + g.t1) / 2;
  assert.ok(track.seals.length > 6);
  for (const preset of PRESETS) for (const told of [true, false]) {
    const engine = new PresenceEngine({ seed: 5 });
    const composer = createComposer();
    engine.handle(perf(preset, 0.45), 0);
    engine.handle(event('speech.started', { utterance_id: 'u' }), 0);
    for (let ms = 0; ms < track.durationMs; ms += 1000 / 60) {
      const mouth = track.sample(ms);
      const { curves } = composer.composeFrame(engine.tick(ms / 1000), mouth, told ? { closure: track.closure(ms) } : {});
      if (track.seals.some((g) => Math.abs(ms - middle(g)) < 10)) {
        assert.ok(lipGap(curves) < lipGap(mouth) + 0.015, `${preset} at ${ms} ms: ${lipGap(curves)} against ${lipGap(mouth)}`);
      }
    }
  }
});

test('she looks at you while her head moves', () => {
  const frames = play([
    [0, event('user.detected', { present: true })],
    ...range(0, 60, 1).map((t) => [t, event('gaze.set_target', { target: 'user', hold_ms: 5000 })]),
  ], range(2, 60, 1 / 30));
  const errors = frames.map((f) => gazeError(f.eyes, f.head, VIEWER));
  // All that is left is presence's own fidget, at most 1.4 across and 0.84 up.
  assert.ok(Math.max(...errors) < 1.7, `worst ${Math.max(...errors)}`);
  const yaw = frames.map((f) => f.head.yaw);
  assert.ok(Math.max(...yaw) - Math.min(...yaw) > 3, 'and the head really was moving');
});

test('while she talks she is mostly on you, and looks away only briefly', () => {
  const mouth = (t) => ({ jawOpen: 0.05 + 0.1 * Math.abs(Math.sin(t * 9)) });
  let on = 0; let all = 0; let longest = 0; let glances = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const engine = new PresenceEngine({ seed });
    const composer = createComposer();
    let run = 0;
    for (let i = 0; i < 14 * 30; i++) {
      const t = i / 30;
      if (i === 60) engine.handle(event('gaze.set_target', { target: 'slightly_right', hold_ms: 900 }), t);
      if (i === 90) engine.handle(event('speech.started', { utterance_id: 'u' }), t);
      const f = composer.composeFrame(engine.tick(t), i < 90 ? null : mouth(t));
      if (t < 3) continue;
      const looking = gazeError(f.eyes, f.head, VIEWER) < 3;
      if (t > 3.25 && t < 4.3) assert.ok(looking, `seed ${seed}: she opens looking at you, ${t}`);
      all += 1; on += looking;
      if (looking) { if (run > 6) glances += 1; run = 0; } else run += 1;
      longest = Math.max(longest, run / 30);
    }
  }
  console.log(`  on you ${(100 * on / all).toFixed(0)}% of the time, longest away ${longest.toFixed(2)} s, ${(glances / 60).toFixed(1)} glances in 11 s`);
  assert.ok(longest <= 1.05);
  assert.ok(on / all > 0.75 && glances > 60, 'and she does glance: a stare is no better');
});

test('a pause or the last word of a phrase brings her eyes back', () => {
  for (const cue of ['pause', 'landing']) {
    const engine = new PresenceEngine({ seed: 3 });
    const composer = createComposer();
    let away = 0;
    for (let i = 0; i < 60 * 5; i++) {
      const t = i / 60;
      if (i === 6) { engine.handle(event('speech.started', { utterance_id: 'u' }), t); engine.handle(event('gaze.set_target', { target: 'user', hold_ms: 9000 }), t); }
      if (i === 180) engine.handle(event('gaze.set_target', { target: 'slightly_left', hold_ms: 9000 }), t);
      const cued = t > 3.1;
      const f = composer.composeFrame(engine.tick(t), { jawOpen: cued && cue === 'pause' ? 0 : 0.1 },
        { accent: { brow: 0, nod: cued && cue === 'landing' ? 0.7 : 0 } });
      if (gazeError(f.eyes, f.head, VIEWER) > 3) away += 1 / 60;
    }
    assert.ok(away > 0.25 && away < 0.6, `${cue}: away ${away} s`);
  }
});

test('the tongue goes straight through', () => {
  const said = { tongueUp: 0.83, tongueOut: 0.41, jawOpen: 0.1 };
  for (const preset of PRESETS) {
    const { curves } = still(preset, 0.45, { mouth: said });
    assert.equal(curves.tongueUp, 0.83);
    assert.equal(curves.tongueOut, 0.41);
  }
  assert.equal(still('warm', 0.45).curves.tongueUp, 0);
});

test('a glance: eyes first, head after, eyes settle where Rob tuned them', () => {
  const frames = play([
    [0, event('gaze.set_target', { target: 'user', hold_ms: 9000 })],
    [4, event('gaze.set_target', { target: 'slightly_left', hold_ms: 9000 })],
    [7, event('gaze.set_target', { target: 'user', hold_ms: 9000 })],
  ], range(3.9, 9, 1 / 60));
  const at = (t) => frames.reduce((a, b) => (Math.abs(b.now - t) < Math.abs(a.now - t) ? b : a));
  const turn = (t) => at(t).head.yaw - at(3.95).head.yaw;
  assert.ok(at(4.12).eyes.yaw > 14, 'her left is positive, and the eyes are already there');
  assert.ok(turn(4.12) < 2, `the head has barely started: ${turn(4.12)}`);
  assert.ok(turn(6.5) > 6, `then it follows: ${turn(6.5)}`);
  const eyes = range(5.5, 6.9, 0.1).map((t) => at(t).eyes.yaw);
  const mean = eyes.reduce((a, b) => a + b) / eyes.length;
  assert.ok(mean > 8 && mean < 14, `eye in head settles near 11 degrees: ${mean}`);
  assert.ok(gazeError(at(7.2).eyes, at(7.2).head, VIEWER) < 3, 'coming back, the eyes find you first');
  assert.ok(turn(7.2) > 4, 'while the head is still turned');
});

test('blinks: only when presence says, fast shut, slow open, and sealed', () => {
  for (const fps of [24, 30, 60, 120]) {
    const engine = new PresenceEngine({ seed: 9 });
    const composer = createComposer();
    engine.handle(perf('surprised', 0.45), 0);
    let onsets = 0; let sealed = 0; let shut = false; let before = null;
    const profile = [];
    for (let i = 0; i < fps * 60; i++) {
      const state = engine.tick(i / fps);
      const { curves } = composer.composeFrame(state, { eyeBlink_L: 1, eyeBlink_R: 1 });
      const start = state.parts.blinkStartedAt;
      if (start !== null && start !== before) { onsets += 1; shut = false; }
      before = start;
      if (curves.eyeBlink_L === 1 && !shut) { sealed += 1; shut = true; }
      if (curves.eyeBlink_L === 1) assert.ok(curves.eyeWide_L + curves.eyeLookDown_L + curves.eyeLookUp_L === 0);
      if (fps === 120 && onsets === 1) profile.push(curves.eyeBlink_L);
    }
    assert.ok(onsets > 5);
    assert.equal(sealed, onsets, `every blink shuts at ${fps} frames a second`);
    if (profile.length) {
      const top = profile.indexOf(1);
      const end = profile.findIndex((v, i) => i > top && v === 0);
      assert.ok(end - profile.lastIndexOf(1) > 2 * top, 'opening takes over twice as long as closing');
    }
  }
});

test('lids follow the eyes down and up', () => {
  const look = (target) => play([[0, event('gaze.set_target', { target, hold_ms: 9000 })]], [2])[0];
  const down = look('down');
  assert.ok(down.eyes.pitch < -5);
  // The iris and the lid's edge drop by about the same distance.
  const lid = (f) => landmarks({ eyeLookDown_L: f.curves.eyeLookDown_L })[43][1] - mesh.rest[43][1];
  const iris = 1.5 * Math.sin((down.eyes.pitch * Math.PI) / 180);
  assert.ok(Math.abs(lid(down) - iris) < 0.06, `lid ${lid(down)}, iris ${iris}`);
  assert.equal(down.curves.eyeLookUp_L, 0);
});

test('first meeting: she looks up, eyes before head, then softens', () => {
  const composer = createComposer();
  composer.lookAway();
  const frames = play([[1, (c, now) => c.lookUp(now)]], [0, 0.9, 1.15, 1.3, 2.2, 3.2], { composer });
  const [open, waiting, eyesUp, , up, soft] = frames;
  for (const f of [open, waiting]) {
    assert.ok(f.head.pitch < -4 && gazeError(f.eyes, f.head, VIEWER) > 15, 'looking down and away');
    assert.ok(f.curves.eyeLookDown_L > 0.25, 'with her lids lowered');
  }
  assert.ok(gazeError(eyesUp.eyes, eyesUp.head, VIEWER) < 3, 'the eyes are on you first');
  assert.ok(eyesUp.head.pitch < -4, 'from under her brows, for a moment');
  assert.ok(Math.abs(up.head.pitch) < 4, 'then the head is up');
  for (let seed = 1; seed < 20; seed++) {
    const c = createComposer();
    c.lookAway();
    for (const f of play([[0.5, (x, now) => x.lookUp(now)]], range(1.5, 2.8, 0.1), { seed, composer: c })) {
      assert.ok(gazeError(f.eyes, f.head, VIEWER) < 1.7, 'having found you, she stays with you');
    }
  }
  assert.ok(soft.curves.mouthSmile_L > 0.2 && soft.curves.cheekSquint_L > 0.2, 'and she softens');
  assert.ok(soft.curves.mouthSmile_L > open.curves.mouthSmile_L + 0.1);
});

test('she cannot get stuck looking down', () => {
  for (const wake of ['user.speech_started', 'assistant.thinking_started']) {
    const composer = createComposer();
    composer.lookAway();
    const [f] = play([[1, event(wake)]], [3], { composer });
    assert.ok(f.head.pitch > -4, wake);
  }
});

test('attentive while you type or talk, still while she thinks', () => {
  // Not at zero: a target commanded before the first frame loses its hold when the
  // scheduler starts. The reference does the same.
  const quiet = [[0.1, event('gaze.set_target', { target: 'user', hold_ms: 60000 })]];
  const [idle] = play(quiet, [4]);
  const [typing] = play(quiet, [4], { extras: () => ({ typing: true }) });
  assert.ok(typing.head.roll - idle.head.roll > 1.5, 'her head tilts');
  assert.ok(typing.curves.browInnerUp_L > idle.curves.browInnerUp_L);

  const sway = (script) => {
    const f = play([...quiet, ...script], range(4, 24, 0.1));
    const spread = (axis) => { const v = f.map((x) => x.head[axis]); return Math.max(...v) - Math.min(...v); };
    return spread('yaw') + spread('pitch') + spread('roll');
  };
  assert.ok(sway([[0, event('assistant.thinking_started')]]) < 0.55 * sway([]));
});

test('accents nudge the brow and head, and nothing else', () => {
  const plain = still('explaining', 0.3);
  const composer = createComposer();
  const engine = new PresenceEngine({ seed: 1 });
  let peak = { nod: 0, brow: 0 };
  const quiet = createComposer();
  for (let i = 0; i < 60; i++) {
    const state = engine.tick(i / 60);
    const hit = i >= 30 && i < 40 ? 1 : 0;
    const a = composer.composeFrame(state, null, { accent: { brow: hit, nod: hit } });
    const b = quiet.composeFrame(state, null);
    peak = {
      nod: Math.max(peak.nod, b.head.pitch - a.head.pitch),
      brow: Math.max(peak.brow, a.curves.browOuterUp_L - b.curves.browOuterUp_L),
    };
    assert.equal(a.curves.mouthSmile_L, b.curves.mouthSmile_L);
  }
  assert.ok(peak.nod > 0.4 && peak.nod < 2, `a nod of ${peak.nod} degrees`);
  assert.ok(peak.brow > 0.04 && peak.brow < 0.25);
  assert.ok(plain.curves.browOuterUp_L > 0);
});

test('the same face at 30 frames a second as at 120', () => {
  const script = [[0.5, perf('concerned', 0.4)], [3, perf('warm', 0.3)]];
  const times = range(1, 6, 0.5);
  const slow = play(script, times, { fps: 30 });
  const fast = play(script, times, { fps: 120 });
  slow.forEach((s, i) => {
    for (const name of ['browInnerUp_L', 'mouthSmile_L', 'cheekSquint_L']) {
      assert.ok(Math.abs(s.curves[name] - fast[i].curves[name]) < 0.03, `${name} at ${s.now}`);
    }
  });
});

test('ten minutes of a storm, and every number stays usable', () => {
  const engine = new PresenceEngine({ seed: 21 });
  const composer = createComposer();
  let now = 0;
  let last = null;
  const t0 = performance.now();
  for (let i = 0; i < 36000; i++) {
    now += i === 20000 ? 45 : 1 / 60; // the page hidden for a while, once
    if (i % 97 === 0) engine.handle(perf(PRESETS[(i / 97) % 12], ((i * 7) % 100) / 100, i % 194 ? {} : { smile: 0.9, brow_activity: 0 }), now);
    if (i % 311 === 0) engine.handle(event(i % 622 ? 'speech.started' : 'speech.completed', { utterance_id: 'u' }), now);
    if (i % 503 === 0) engine.handle(event(i % 1006 ? 'user.speech_started' : 'user.speech_ended'), now);
    const { curves, head, eyes } = composer.composeFrame(engine.tick(now), { jawOpen: Math.abs(Math.sin(now * 9)) * 0.3 });
    for (const name of CURVES) assert.ok(curves[name] >= 0 && curves[name] <= 1, `${name}: ${curves[name]}`);
    assert.ok(Math.hypot(head.yaw, head.pitch, head.roll) < 30 && Math.abs(eyes.yaw) <= 35);
    if (last && i !== 20000) {
      const speed = Math.hypot(head.yaw - last.yaw, head.pitch - last.pitch, head.roll - last.roll) * 60;
      assert.ok(speed < 60, `the head jumped at ${speed} degrees a second`);
    }
    last = head;
  }
  console.log(`  ${((performance.now() - t0) / 36000 * 1000).toFixed(1)} microseconds a frame`);
});
