// Unpacks face.bin.gz: cage, curves, light transfer, hair strands. See tools/face/pack.py for the writer.
const unzz = (u) => (u >>> 1) ^ -(u & 1);

export async function loadFace(url, onBytes) {
  const res = await fetch(url); if (!res.ok) throw new Error(`face: ${url} ${res.status}`);
  let bytes = new Uint8Array(await res.arrayBuffer()); onBytes?.(bytes.byteLength);
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  return parse(bytes);
}

export function parse(bytes) {
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), n0 = new DataView(buf).getUint32(0, true);
  const h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n0))), at = 4 + n0, types = { u1: Uint8Array, i1: Int8Array, u2: Uint16Array, u4: Uint32Array };
  const sec = (k) => { const [o, t, n] = h.sec[k]; return new types[t](buf, at + o, n); };
  const N = h.cage, u16 = (a, o, n) => { const r = new Uint16Array(n); for (let i = 0; i < n; i++) r[i] = a[o + i] | (a[o + n + i] << 8); return r; };
  const quads = (k, n) => { const a = sec(k), q = new Uint32Array(n * 4); for (let c = 0; c < 4; c++) { const p = u16(a, c * 2 * n, n); let v = 0; for (let i = 0; i < n; i++) { v += unzz(p[i]); q[i * 4 + c] = v; } } return q; };
  const q = quads('quads', h.quads), qIn = quads('quadsIn', h.quadsIn), qLac = quads('quadsLac', h.quadsLac);
  // up to three lower-numbered neighbours per vertex, highest first
  const pr = new Int32Array(N * 3).fill(-1);
  const add = (a, b) => { if (a === b) return; const i = Math.max(a, b) * 3, v = Math.min(a, b); for (let k = 0; k < 3; k++) { const c = pr[i + k]; if (c === v) return; if (c < v) { for (let j = 2; j > k; j--) pr[i + j] = pr[i + j - 1]; pr[i + k] = v; return; } } };
  for (const Q of [q, qIn, qLac]) for (let i = 0; i < Q.length; i += 4) { add(Q[i], Q[i + 1]); add(Q[i + 1], Q[i + 2]); add(Q[i + 2], Q[i + 3]); add(Q[i + 3], Q[i]); }
  for (let i = 1; i < N; i++) if (pr[i * 3] < 0) pr[i * 3] = i - 1;
  const undo = (get, n = N, wrap = false) => { const v = new Int32Array(N); for (let i = 0; i < n; i++) { let s = 0, m = 0; for (let k = 0; k < 3; k++) { const p = pr[i * 3 + k]; if (p >= 0) { s += v[p]; m++; } } const x = get(i) + Math.floor(s / (m || 1)); v[i] = wrap ? x & 65535 : x; } return v; };

  const pos = new Float32Array(N * 3); { const a = sec('pos'); for (let c = 0; c < 3; c++) { const p = u16(a, c * 2 * N, N), v = undo((i) => unzz(p[i]), N, true); for (let i = 0; i < N; i++) pos[i * 3 + c] = v[i] * h.st[c] + h.lo[c]; } }
  const nS = h.parts.sockets, uv = new Float32Array(nS * 2); { const a = sec('uv'); for (let c = 0; c < 2; c++) { const p = u16(a, c * 2 * nS, nS); let v = 0; for (let i = 0; i < nS; i++) { v = (v + unzz(p[i])) & 65535; uv[i * 2 + c] = v / 65535 * (c ? 2 : 2); } } }
  const uvx = new Map(); { const c = sec('uvxC'), v = sec('uvxV'); for (let i = 0; i < c.length; i++) uvx.set(c[i], [v[i * 2] / 65535 * 2, v[i * 2 + 1] / 65535 * 2]); }
  const bits = (a, i) => (a[i >> 3] >> (7 - (i & 7))) & 1, mb = Math.ceil(N / 8);
  const morphs = h.morphs.map((m) => { // dense xyz + log occlusion
    const d = new Float32Array(N * 4), a = sec('m:' + m.n), ix = new Uint32Array(m.k); for (let i = 0, k = 0; i < N; i++) if (bits(a, i)) ix[k++] = i;
    for (let c = 0; c < 3; c++) { const p = u16(a, mb + c * 2 * m.k, m.k), r = new Int32Array(N), v = new Int32Array(N); for (let k = 0; k < m.k; k++) r[ix[k]] = unzz(p[k]);
      for (let k = 0; k < m.k; k++) { const i = ix[k]; let s = 0, n = 0; for (let j = 0; j < 3; j++) { const q = pr[i * 3 + j]; if (q >= 0) { s += v[q]; n++; } } v[i] = r[i] + Math.floor(s / (n || 1)); d[i * 4 + c] = v[i] * m.s; } }
    if (m.o) { const b = sec('o:' + m.n), v = new Int32Array(N); for (let i = 0, k = mb; i < N; i++) if (bits(b, i)) { let s = 0, n = 0; for (let j = 0; j < 3; j++) { const q = pr[i * 3 + j]; if (q >= 0) { s += v[q]; n++; } } v[i] = unzz(b[k++]) + Math.floor(s / (n || 1)); d[i * 4 + 3] = v[i] / 40; } }
    return { name: m.n, d };
  });
  const nT = h.transfer.n, T = new Float32Array(N * 48), prev = new Int32Array(N * 16); 'RGB'.split('').forEach((c, ci) => { const a = sec('t' + c); for (let k = 0; k < 16; k++) { const v = undo((i) => unzz(a[k * nT + i]), nT); for (let i = 0; i < nT; i++) { const x = (prev[i * 16 + k] += v[i]); T[i * 48 + ci * 16 + k] = x * h.transfer.scale; } } });
  for (let i = nT; i < N; i++) for (let ci = 0; ci < 3; ci++) T[i * 48 + ci * 16] = .28;
  const sB = sec('sBary');
  return { h, N, pos, uv, uvx, q, qIn, qLac, morphs, T, scalp: sec('scalp'), strands: { idx: sec('sIdx'), bary: sB, lift: sec('sLift'), meta: sec('sMeta'), n: h.nStrand, pts: h.nPt } };
}
