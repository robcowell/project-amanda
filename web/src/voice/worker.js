// The voice model, off the main thread so the face never waits for it. Built into assets/voice/voice-worker.js by
// tools/voice/build-worker.mjs. One thread: claude.ai pages are not cross-origin isolated, and this build needs no
// shared memory, which iPhones are fussy about.
import * as ort from '../../tools/voice/vendor/ort.wasm-core.min.js';
import { fetchGz, unpack } from './unpack.js';
import { shape } from './shape.js';

// The runtime keeps its memory to itself; this is how the page can say how much the voice costs.
let memory = null;
for (const k of ['instantiate', 'instantiateStreaming']) { const f = WebAssembly[k]; if (f) WebAssembly[k] = async (...a) => { const r = await f(...a), e = (r.instance ?? r).exports; for (const x in e) if (e[x] instanceof WebAssembly.Memory) memory = e[x]; return r; }; }

let session = null, style = null, head = null, chain = Promise.resolve();

async function load({ base, manifest }) {
  const url = ([f]) => new URL(f, base).href, sum = (a) => a.reduce((s, [, n]) => s + n, 0), total = sum(manifest.model) + sum(manifest.runtime);
  let got = 0, last = 0; const t0 = performance.now();
  const bytes = (n) => { got += n; const now = performance.now(); if (now - last > 100 || got >= total) { last = now; postMessage({ type: 'progress', loaded: got, total }); } };
  // The runtime first: it is small, and a phone that cannot run it need not download the voice.
  const wasm = await fetchGz(manifest.runtime.map(url), manifest.runtimeSize, bytes);
  if (!WebAssembly.validate(wasm)) throw new Error('this browser cannot run the voice (no WebAssembly SIMD)');
  const packed = await fetchGz(manifest.model.map(url), manifest.modelSize, bytes), t1 = performance.now();
  const u = unpack(packed); style = u.style; head = u.head;
  const blob = URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' }));
  ort.env.wasm.numThreads = 1; ort.env.wasm.proxy = false; ort.env.wasm.wasmPaths = { 'ort-wasm.wasm': blob, 'ort-wasm-simd.wasm': blob };
  session = await ort.InferenceSession.create(u.model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all', enableMemPattern: false, enableCpuMemArena: false, extra: { session: { disable_prepacking: '1' } } }); // the last three: 155 MB instead of 386, at the same speed
  URL.revokeObjectURL(blob);
  // The first run is slow; the next say how fast this phone is. A busy moment must not condemn it, so the best run counts.
  const t2 = performance.now(); let rtf = Infinity;
  for (let k = 0; k < 2 || (k < 5 && rtf > .8); k++) { const r = await run(manifest.warm), v = r.ms / (r.samples.length / head.sampleRate * 1000); if (k) rtf = Math.min(rtf, v); }
  postMessage({ type: 'ready', fetchMs: t1 - t0, buildMs: t2 - t1, warmMs: performance.now() - t2, rtf, sampleRate: head.sampleRate, heapMB: Math.round((memory?.buffer.byteLength ?? 0) / 1048576) });
}

async function run({ ids, min, max, speed, chars }) {
  const n = ids.length, [rows, dim] = head.style, row = Math.min(chars, rows - 1), t = performance.now();
  const o = await session.run({
    input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, n]), style: new ort.Tensor('float32', style.slice(row * dim, (row + 1) * dim), [1, dim]),
    speed: new ort.Tensor('float32', Float32Array.of(speed), [1]), dur_min: new ort.Tensor('float32', Float32Array.from(min), [n]), dur_max: new ort.Tensor('float32', Float32Array.from(max), [n]),
  });
  const samples = new Float32Array(o.waveform.data), frames = Int32Array.from(o.duration.data, Number);
  for (const k in o) o[k].dispose?.();
  return { samples, frames, ms: performance.now() - t };
}

onmessage = ({ data: m }) => {
  chain = chain.then(async () => {
    try {
      if (m.type === 'load') await load(m);
      else if (m.type === 'say') { const r = await run(m), t = performance.now(), s = shape(r.samples, m.phones, m.owner, r.frames, { sampleRate: head.sampleRate, msPerFrame: head.frame / head.sampleRate * 1000 }); postMessage({ type: 'said', key: m.key, ms: r.ms + performance.now() - t, alignMs: performance.now() - t, heapMB: Math.round((memory?.buffer.byteLength ?? 0) / 1048576), ...s }, [s.samples.buffer]); }
    } catch (e) { postMessage({ type: 'error', key: m.key, message: String(e?.message ?? e) }); }
  });
};
