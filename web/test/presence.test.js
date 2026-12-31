import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import {
  EVENTS, GAZE_TARGETS, PRESETS, PresenceEngine, decode, isKnownEvent, parse,
} from '../src/presence/index.js';

// ------------------------------------------------------------------------- //
// Parity: the same draws must give the same face as the Python reference.
// ------------------------------------------------------------------------- //

const TOLERANCE = 1e-6;
const { scale, sessions } = JSON.parse(
  gunzipSync(readFileSync(new URL('./presence-traces.json.gz', import.meta.url))),
);

const view = (b64) => { const b = Buffer.from(b64, 'base64'); return new DataView(b.buffer, b.byteOffset, b.length); };
const unpack = (b64, bytes, read) => {
  const v = view(b64);
  return Array.from({ length: v.byteLength / bytes }, (_, i) => v[read](i * bytes, true));
};

/** Hands back recorded draws in order, and knows if too many were asked for. */
function replay(session) {
  const floats = unpack(session.draws, 8, 'getFloat64');
  const bits = [...session.bits];
  let used = 0;
  return {
    random() { assert.ok(used < floats.length, 'drew more than Python did'); return floats[used++]; },
    getrandbits() { return bits.shift(); },
    get left() { return floats.length - used + bits.length; },
  };
}

for (const session of sessions) {
  test(`parity with Python: ${session.name}`, () => {
    const rng = replay(session);
    const engine = new PresenceEngine({ rng });
    const steps = typeof session.steps_ms === 'number'
      ? Array(session.frames - 1).fill(session.steps_ms)
      : unpack(session.steps_ms, 2, 'getUint16');
    const numeric = Object.entries(session.numeric).map(([key, b64]) => ({
      key, want: unpack(b64, 4, 'getInt32').map((v) => v / scale), sum: 0,
    }));
    const discrete = Object.entries(session.discrete).map(([key, changes]) => ({ key, changes, next: 0, value: null }));
    const events = [...session.events];

    let ms = 0;
    let worst = 0;
    [0, ...steps].forEach((step, frame) => {
      ms += step;
      while (events.length && events[0][0] <= ms) {
        const [at, envelope] = events.shift();
        assert.ok(engine.handle(envelope, at / 1000));
      }
      const state = engine.tick(ms / 1000);

      for (const d of discrete) {
        if (d.changes[d.next]?.[0] === frame) d.value = d.changes[d.next++][1];
        assert.equal(state[d.key], d.value, `${d.key} at frame ${frame}`);
      }
      const full = (frame + 1) % session.window === 0;
      const w = (frame + 1) / session.window - 1;
      for (const n of numeric) {
        n.sum += state[n.key];
        if (!full) continue;
        const off = Math.max(
          Math.abs(state[n.key] - n.want[2 * w]),
          Math.abs(n.sum / session.window - n.want[2 * w + 1]),
        );
        worst = Math.max(worst, off);
        assert.ok(off <= TOLERANCE, `${n.key} off by ${off} at frame ${frame}`);
        n.sum = 0;
      }
    });

    assert.equal(rng.left, 0, 'drew fewer than Python did');
    assert.equal(engine.smoother.refused, session.refused);
    console.log(`  ${session.name}: ${session.frames} frames, worst difference ${worst.toExponential(1)}`);
  });
}

test('the traces exercise every event, preset and gaze target', () => {
  const events = sessions.flatMap((s) => s.events.map(([, e]) => e));
  const seen = (pick) => new Set(events.map(pick).filter(Boolean)).size;
  assert.equal(seen((e) => e.event), EVENTS.length);
  assert.equal(new Set(sessions.flatMap((s) => s.discrete.preset.map((c) => c[1]))).size, PRESETS.length);
  assert.equal(new Set(sessions.flatMap((s) => s.discrete.gaze_target.map((c) => c[1]))).size, GAZE_TARGETS.length);
});

test('her own generator is seeded, and different by default', () => {
  const run = (options) => {
    const engine = new PresenceEngine(options);
    let s;
    for (let i = 0; i < 1200; i++) s = engine.tick(i / 60);
    return JSON.stringify(s);
  };
  assert.equal(run({ seed: 7 }), run({ seed: 7 }));
  assert.notEqual(run({ seed: 7 }), run({ seed: 8 }));
  assert.notEqual(run(), run());
});

// ------------------------------------------------------------------------- //
// Protocol v1. The same fixture and the same cases as AmandaBridgeTests.cpp.
// ------------------------------------------------------------------------- //

const inl = readFileSync(new URL(
  '../../unreal/AmandaBridge/Source/AmandaBridge/Private/Tests/AmandaSampleSession.inl', import.meta.url,
), 'utf8');
const wire = [...inl.matchAll(/TEXT\("((?:[^"\\]|\\.)*)"\)/g)].map((m) => JSON.parse(`"${m[1]}"`));

const read = (event, payload) => {
  const { envelope } = decode({ version: 1, event, payload });
  return parse(envelope);
};

test('decodes the exact bytes the orchestrator sends', () => {
  assert.ok(wire.length > 30);
  const seen = new Set();
  const engine = new PresenceEngine({ seed: 1 });
  for (const line of wire) {
    const decoded = decode(line);
    assert.ok(decoded.ok, `${line}: ${decoded.error}`);
    const parsed = parse(decoded.envelope);
    assert.ok(parsed.ok, `${line}: ${parsed.error}`);
    assert.deepEqual(parsed.warnings, []);
    // Nothing on the wire may be lost or altered in reading it.
    for (const [key, value] of Object.entries(JSON.parse(line).payload)) {
      assert.deepEqual(parsed.payload[key], value, key);
    }
    assert.ok(engine.handle(line, 0));
    seen.add(parsed.event);
  }
  assert.equal(seen.size, 15, 'the sample session exercises all fifteen events');
  assert.deepEqual([...seen].sort(), [...EVENTS].sort());
});

test('refuses what cannot be read', () => {
  for (const bad of [
    'not json at all', '[]', 'null', '7',
    '{"version":2,"event":"avatar.reset","payload":{}}',
    '{"event":"avatar.reset"}',
    '{"version":1,"payload":{}}',
    '{"version":1,"event":7}',
    '{"version":1,"event":"avatar.reset","payload":[]}',
    '{"version":1,"event":"avatar.reset","timestamp":"noon"}',
  ]) assert.equal(decode(bad).ok, false, bad);

  const bare = decode('{"version":1,"event":"avatar.reset"}');
  assert.deepEqual(bare.envelope, { version: 1, event: 'avatar.reset', timestamp: 0, payload: {} });
});

test('compatibility: unknown events, fields and presets are survivable', () => {
  const unknown = decode('{"version":1,"event":"breath.hold","payload":{}}');
  assert.ok(unknown.ok, 'an unknown event still decodes');
  assert.equal(isKnownEvent('breath.hold'), false);
  assert.equal(isKnownEvent('constructor'), false);
  assert.equal(parse(unknown.envelope).unknown, true);

  const extra = read('performance.update', { preset: 'warm', intensity: 0.3, jaw_tension: 0.4 });
  assert.ok(extra.ok);
  assert.equal(extra.payload.preset, 'warm');
  assert.equal('jaw_tension' in extra.payload, false);

  assert.equal(read('performance.update', { preset: 'smug', intensity: 0.2 }).payload.preset, 'neutral_attentive');
  assert.equal(read('gaze.set_target', { target: 'ceiling' }).payload.target, 'user');
});

test('payloads: required, optional, clamped and defaulted', () => {
  assert.equal(read('performance.update', { intensity: 0.2 }).ok, false);
  assert.equal(read('performance.update', { preset: 'warm' }).ok, false);
  assert.equal(read('user.detected', {}).ok, false);

  const p = read('performance.update', { preset: 'considering', intensity: 0.28, eye_contact: 0.55 }).payload;
  assert.equal(p.eye_contact, 0.55);
  assert.equal(p.smile, null, 'an omitted override stays absent');
  assert.equal(p.transition_ms, 450);

  // Clamped, not refused: by now refusing only means she misses a direction.
  const loud = read('performance.update', { preset: 'warm', intensity: 1.4, smile: -1, transition_ms: -5 });
  assert.equal(loud.payload.intensity, 1);
  assert.equal(loud.payload.smile, 0);
  assert.equal(loud.payload.transition_ms, 0);
  assert.equal(loud.warnings.length, 3, 'and it says so');

  const cancelled = read('speech.cancelled', { utterance_id: 'u' }).payload;
  assert.deepEqual([cancelled.reason, cancelled.fade_ms], ['barge_in', 80]);
  const started = read('speech.started', { utterance_id: 'u' }).payload;
  assert.deepEqual([started.audio_channel, started.sample_rate, started.duration_ms], ['stream', 24000, null]);
  const gaze = read('gaze.set_target', { target: 'distant' }).payload;
  assert.deepEqual([gaze.hold_ms, gaze.transition_ms], [0, 220]);
});

test('nothing on the wire can break her', () => {
  const problems = [];
  const engine = new PresenceEngine({ seed: 1, onProblem: (text) => problems.push(text) });
  for (const junk of [undefined, null, '', '{', 3, {}, { version: 1, event: 'performance.update' },
    { version: 1, event: 'gaze.set_target', payload: { target: null } }]) {
    assert.equal(engine.handle(junk, 0), false);
  }
  assert.equal(problems.length, 8);
  assert.equal(engine.problems.ignored, 8);
  for (const v of Object.values(engine.tick(0))) assert.ok(typeof v !== 'number' || Number.isFinite(v));
});

test('a reset drops the mood and keeps her alive', () => {
  const engine = new PresenceEngine({ seed: 3 });
  engine.handle({ version: 1, event: 'performance.update', payload: { preset: 'surprised', intensity: 0.45 } }, 0);
  engine.handle({ version: 1, event: 'speech.started', payload: { utterance_id: 'u' } }, 0);
  const before = engine.tick(1);
  engine.handle({ version: 1, event: 'avatar.reset' }, 1.01);
  const after = engine.tick(1.02);
  assert.equal(after.preset, 'neutral_attentive');
  assert.equal(after.speaking, false);
  assert.ok(Math.abs(after.head_yaw - before.head_yaw) < 0.2, 'the head did not jump');
});
