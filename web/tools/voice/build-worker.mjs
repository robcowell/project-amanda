// Builds the files the page fetches for the on-device voice, apart from the model itself (pack.py makes that):
//   node tools/voice/build-worker.mjs [path/to/ort-wasm-simd.wasm]
// voice-worker.js = our worker + onnxruntime-web 1.18.0 (MIT); amanda-runtime.bin = its wasm, gzipped, because not every
// host compresses or even serves .wasm. Also completes voice.json, the list the worker reads.
import { build } from 'esbuild'
import { gzipSync, gunzipSync } from 'node:zlib'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deviceInput } from '../../src/voice/device.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..'), out = join(root, 'assets/voice')
await build({ entryPoints: [join(root, 'src/voice/worker.js')], outfile: join(out, 'voice-worker.js'), bundle: true, format: 'iife', minify: true, target: ['es2022', 'safari16'], legalComments: 'eof', external: ['fs', 'path', 'worker_threads', 'os', 'perf_hooks', 'util', 'crypto'], logLevel: 'warning', define: { 'import.meta.url': 'self.location.href' } })
const j = join(out, 'voice.json'), man = JSON.parse(readFileSync(j, 'utf8')), rt = join(out, 'amanda-runtime.bin')
if (process.argv[2]) writeFileSync(rt, gzipSync(readFileSync(process.argv[2]), { level: 9 }))
if (!existsSync(rt)) throw new Error('give the path of ort-wasm-simd.wasm once')
man.runtime = [['amanda-runtime.bin', readFileSync(rt).length]]
man.runtimeSize = gunzipSync(readFileSync(rt)).length
man.modelSize = gunzipSync(Buffer.concat(man.model.map(([f]) => readFileSync(join(out, f))))).length
man.warm = deviceInput('Lovely to meet you.').input
writeFileSync(j, JSON.stringify(man))
console.log(man.model, man.runtime, 'worker', readFileSync(join(out, 'voice-worker.js')).length)
