// Learns align-table.js from the voice itself: node tools/voice/train-align.mjs EDITED_FP32.onnx voices.bin WORKDIR [--reuse]   for the one voice named here
// Starts from the model's own durations (moved by the measured lead), then settles by re-aligning and re-averaging.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { deviceInput } from '../../src/voice/device.js'
import { level } from '../../src/voice/shape.js'
import { timesFrom } from '../../src/voice/tokens.js'
import { DIM, LEAD_MS, STEP, align, features, statesOf } from '../../src/voice/align.js'

const [model, voices, work] = process.argv.slice(2), here = new URL('.', import.meta.url).pathname
const TEXT = readFileSync(here + 'sentences.txt', 'utf8').split('\n').filter(Boolean)
mkdirSync(work, { recursive: true })
const made = TEXT.map((t) => deviceInput(t)); writeFileSync(work + '/in.json', JSON.stringify(made.map((m) => m.input)))
if (!process.argv.includes('--reuse')) execFileSync('python3', [here + 'render.py', model, voices, work + '/in.json', work, '--voice', 'Rosie'], { stdio: 'inherit' })
const data = made.map((m, n) => { const b = readFileSync(`${work}/${n}.f32`), x = level(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))); return { x, feats: features(x), phones: timesFrom(m.phones, m.owner, JSON.parse(readFileSync(`${work}/${n}.json`)), 25).phones } })

function learn(segments) {
  const acc = {}
  for (const { feats: { f, T }, states } of segments) for (const [name, a, b] of states) { const s = acc[name] ??= { n: 0, m: new Float64Array(DIM), q: new Float64Array(DIM) }; for (let t = Math.max(0, a); t < Math.min(T, b); t++) { s.n++; for (let d = 0; d < DIM; d++) { const v = f[t * DIM + d]; s.m[d] += v; s.q[d] += v * v } } }
  const table = {}
  for (const [name, s] of Object.entries(acc)) { if (s.n < 8) continue; const m = [], v = []; let g = 0; for (let d = 0; d < DIM; d++) { m[d] = s.m[d] / s.n; v[d] = Math.max(s.q[d] / s.n - m[d] ** 2, .04); g += Math.log(v[d]) } table[name] = { m, v, g } }
  return table
}
let seg = data.map((d) => ({ feats: d.feats, states: d.phones.flatMap((p, o) => { const st = statesOf(p.p), a = (p.t0 - LEAD_MS) / STEP, w = (p.t1 - p.t0) / STEP / st.length; return st.map((s, k) => [s, Math.round(a + k * w), Math.round(a + (k + 1) * w), o]) }) })), table = learn(seg), last = null
for (let it = 0; it < 12; it++) {
  const got = data.map((d) => align(d.x, d.phones, table, d.feats)); let moved = 0, n = 0
  if (last) got.forEach((g, i) => g.phones.forEach((p, k) => { moved += Math.abs(p.t0 - last[i].phones[k].t0); n++ })); last = got
  seg = got.map((g, i) => ({ feats: data[i].feats, states: g.states })).filter((s) => s.states); table = learn(seg)
  if (it % 3 === 2 || it === 11) console.log('pass', it, 'aligned', seg.length, '/', data.length, 'boundaries moved', n ? (moved / n).toFixed(1) : '-', 'ms')
}
const r = (a, k) => a.map((v) => Math.round(v * k) / k)
writeFileSync(here + '../../src/voice/align-table.js', '// Learned by tools/voice/train-align.mjs. Mean and spread of the sound of each phone.\nexport default ' + JSON.stringify(Object.fromEntries(Object.entries(table).map(([k, t]) => [k, { m: r(t.m, 100), v: r(t.v, 100), g: Math.round(t.g * 100) / 100 }]))) + '\n')
console.log(Object.keys(table).length, 'states')
writeFileSync(work + '/aligned.json', JSON.stringify(last.map((g, i) => ({ text: TEXT[i], phones: g.phones, before: data[i].phones }))))
