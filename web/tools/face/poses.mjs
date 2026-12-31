// What the app really shows, as shots for shot.cjs: a settled feeling at a real intensity, silent or in the middle of a line.
//   node tools/face/poses.mjs warm:.3 enthusiastic:.45 warm:.3@hello-0:1480 > shots.json      (intensity, optionally @line:milliseconds)
import { readFileSync } from 'node:fs';
import { buildTrack } from '../../src/mouth/index.js';
import { PresenceEngine } from '../../src/presence/index.js';
import { createComposer } from '../../src/perform/index.js';
const lines = JSON.parse(readFileSync(new URL('../../assets/voice/greetings.json', import.meta.url))).lines, shots = [], ev = (event, payload = {}) => ({ version: 1, event, payload });
for (const a of process.argv.slice(2)) { const [feel, say] = a.split('@'), [preset, k] = feel.split(':'), [id, ms = 0] = (say || '').split(':');
  const line = lines.find((l) => l.id === id), track = line && buildTrack(line.phones.map(([p, stress, word, t0, t1, punct]) => ({ p, stress, word, t0, t1, punct })), { seed: 3 }), engine = new PresenceEngine({ seed: 5 }), c = createComposer({ viewer: [0, 0, 118] }); let f;
  const start = 4, end = start + (line ? +ms / 1000 : 0); for (let now = 0; now <= end + 1e-6; now += 1 / 60) { const t = (now - start) * 1000;
    if (now < 1 / 60) engine.handle(ev('performance.update', { preset: 'warm', intensity: 0, transition_ms: 100 }), now); if (Math.abs(now - 2.5) < 1 / 120) engine.handle(ev('performance.update', { preset, intensity: +k, transition_ms: 400 }), now); if (line && Math.abs(t) < 8) engine.handle(ev('speech.started', { utterance_id: 'u' }), now);
    f = c.composeFrame(engine.tick(now), line && t >= 0 ? track.sample(t) : {}, line && t >= 0 ? { accent: track.accent?.(t), closure: track.closure?.(t) } : {}); }
  const curves = { ...f.curves }; for (const s of ['_L', '_R']) curves['eyeBlink' + s] = 0;                                       // stills: never caught in a blink
  shots.push({ out: a.replace(/[^\w]+/g, '-') + '.png', w: 390, h: 844, curves, head: { yaw: f.head.yaw * .3, pitch: f.head.pitch, roll: f.head.roll }, eyes: { yaw: -f.head.yaw * .3, pitch: -f.head.pitch } }); }
console.log(JSON.stringify(shots));
