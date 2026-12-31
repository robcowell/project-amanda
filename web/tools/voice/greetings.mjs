// Makes the hello lines: node tools/voice/greetings.mjs EDITED_FP32.onnx voices.bin WORKDIR [VOICE]   (needs python3 with onnxruntime, and ffmpeg)
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { deviceInput } from '../../src/voice/device.js'
import { shape } from '../../src/voice/shape.js'
import { onsetOf } from '../../src/voice/greeting.js'

const LINES = [
  "Hello, I'm Amanda. It's lovely to meet you.",
  "Oh, hello! I'm Amanda. How are you today?",
  "Hi, I'm Amanda. What's on your mind?",
  "Hello. I'm Amanda. Shall we have a chat?",
]
const [model, voices, work, voice = 'Rosie'] = process.argv.slice(2), here = new URL('.', import.meta.url).pathname, out = here + '../../assets/voice/', SR = 24000
mkdirSync(work, { recursive: true })
const made = LINES.map((t) => deviceInput(t, { preset: 'warm' }))
writeFileSync(work + '/in.json', JSON.stringify(made.map((m) => m.input)))
execFileSync('python3', [here + 'render.py', model, voices, work + '/in.json', work, '--voice', voice], { stdio: 'inherit' })
let total = 0
const lines = LINES.map((text, n) => {
  const b = readFileSync(`${work}/${n}.f32`), t = shape(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), made[n].phones, made[n].owner, JSON.parse(readFileSync(`${work}/${n}.json`)))
  const x = t.samples, file = `hello-${n}.mp3`
  writeFileSync(`${work}/${n}.lvl`, Buffer.from(x.buffer))
  const raw = ['-loglevel', 'error', '-y', '-f', 'f32le', '-ar', SR, '-ac', 1, '-i', `${work}/${n}.lvl`].map(String)
  execFileSync('ffmpeg', [...raw, '-c:a', 'libmp3lame', '-b:a', '32k', '-map_metadata', '-1', out + file]); execFileSync('ffmpeg', [...raw, `${work}/hello-${n}.wav`])
  total += statSync(out + file).size
  return { id: `hello-${n}`, text, file, durationMs: x.length / SR * 1000, onsetMs: Math.round(onsetOf(x, SR) / SR * 1000), phones: t.phones.map((p) => [p.p, p.stress, p.word, Math.round(p.t0), Math.round(p.t1), ...(p.punct ? [p.punct] : [])]) }
})
writeFileSync(out + 'greetings.json', JSON.stringify({ sampleRate: SR, voice, lines }))
console.log(lines.map((l) => [l.text, l.durationMs]), 'mp3 bytes', total, 'json', statSync(out + 'greetings.json').size)
