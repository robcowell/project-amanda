// Fetches the packed voice and rebuilds the fp32 model in memory. Runs in the Worker (and in node, for tests).

/** Files in order -> one gunzipped Uint8Array of known size. Progress counts bytes over the wire. */
export async function fetchGz(urls, size, onBytes = () => {}, fetchImpl = fetch) {
  let k = 0, reader = null;
  const src = new ReadableStream({
    async pull(c) {
      for (;;) {
        if (!reader) { if (k >= urls.length) return c.close(); const r = await fetchImpl(urls[k++]); if (!r.ok) throw new Error(`${r.status} for ${urls[k - 1]}`); reader = r.body.getReader(); }
        const { done, value } = await reader.read();
        if (done) { reader = null; continue; }
        onBytes(value.length); return c.enqueue(value);
      }
    },
  });
  const out = new Uint8Array(size), rd = src.pipeThrough(new DecompressionStream('gzip')).getReader(); let at = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; if (at + value.length > size) throw new Error('voice file longer than expected'); out.set(value, at); at += value.length; }
  if (at !== size) throw new Error(`voice file cut short: ${at} of ${size}`);
  return out;
}

/** The container made by tools/voice/pack.py -> { model: Uint8Array (ONNX, fp32), style: Float32Array rows x 256, head } */
export function unpack(b) {
  const td = new TextDecoder(), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (td.decode(b.subarray(0, 4)) !== 'AMV1') throw new Error('not a voice file');
  const hl = dv.getUint32(4, true), head = JSON.parse(td.decode(b.subarray(8, 8 + hl)));
  let sk = 8 + hl, p = sk + head.skeleton, at = 0; const model = new Uint8Array(head.total);
  const floats = (n) => { const f = new Float32Array(n); new Uint8Array(f.buffer).set(b.subarray(p, p + n * 4)); p += n * 4; return f; };
  const bytes = (n) => { const i = new Int8Array(b.buffer, b.byteOffset + p, n); p += n; return i; };
  for (const [off, pre, ch, post] of head.tensors) {
    model.set(b.subarray(sk, sk + off - at), at); sk += off - at;
    const s = floats(ch), q = bytes(pre * ch * post), f = new Float32Array(q.length); let k = 0;
    for (let a = 0; a < pre; a++) for (let c = 0; c < ch; c++) { const v = s[c]; for (let e = k + post; k < e; k++) f[k] = q[k] * v; }
    model.set(new Uint8Array(f.buffer), off); at = off + f.byteLength;
  }
  model.set(b.subarray(sk, sk + head.total - at), at);
  const [rows, dim] = head.style, vs = floats(rows), vq = bytes(rows * dim), style = new Float32Array(rows * dim);
  for (let r = 0; r < rows; r++) for (let d = 0; d < dim; d++) style[r * dim + d] = vq[r * dim + d] * vs[r];
  return { model, style, head };
}
