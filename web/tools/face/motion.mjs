// A few seconds of her really talking, as shots for shot.cjs: node tools/face/motion.mjs hello-0 [from] [to] [step] [preset] > shots.json
// The real chain: measured phone times -> mouth track -> presence -> perform. Jumps between frames are listed on stderr.
import { readFileSync } from 'node:fs';
import { buildTrack } from '../../src/mouth/index.js';
import { PresenceEngine } from '../../src/presence/index.js';
import { createComposer } from '../../src/perform/index.js';
import { mapCurves } from '../../src/face/curvemap.js';
const [id = 'hello-0', from = 0, to = 2500, step = 100, preset = 'warm'] = process.argv.slice(2), at = (p) => new URL('../../' + p, import.meta.url);
const line = JSON.parse(readFileSync(at('assets/voice/greetings.json'))).lines.find((l) => l.id === id);
const phones = line.phones.map(([p, stress, word, t0, t1, punct]) => ({ p, stress, word, t0, t1, punct })), track = buildTrack(phones, { seed: 3 });
const engine = new PresenceEngine({ seed: 11 }), composer = createComposer(), ev = (event, payload = {}) => ({ version: 1, event, payload }), shots = [], W = new Map(), H = { blinkK: 1.2 }; let last = null, jumps = [];
engine.handle(ev('performance.update', { preset, intensity: .45, transition_ms: 500 }), 0);
for (let i = 0, next = +from; i < 60 * (+to / 1000 + 2) + 1; i++) { const now = i / 60, ms = (now - 2) * 1000; if (Math.abs(ms) < 8) engine.handle(ev('speech.started', { utterance_id: 'u' }), now);
  const f = composer.composeFrame(engine.tick(now), ms >= 0 ? track.sample(ms) : {}, ms >= 0 ? { accent: track.accent?.(ms), closure: track.closure?.(ms) } : {});
  mapCurves(f.curves, f.eyes.yaw, f.eyes.pitch, W, H); const v = Object.fromEntries(W); if (last && ms >= 0) for (const k of new Set([...Object.keys(v), ...Object.keys(last)])) { const d = Math.abs((v[k] || 0) - (last[k] || 0)); if (d > .12) jumps.push([Math.round(ms), k, +d.toFixed(2)]); } last = v;
  if (ms >= next - 1e-6 && ms <= +to) { next += +step; shots.push({ ms: Math.round(ms), curves: { ...f.curves }, head: { ...f.head }, eyes: { ...f.eyes } }); } }
console.error('jumps over .12 in one 60 Hz frame:', jumps.length, JSON.stringify(jumps.slice(0, 30))); console.log(JSON.stringify(shots));
