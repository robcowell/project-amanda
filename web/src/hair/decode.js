// hair.bin -> typed arrays. No WebGL here, so the tests can run it in Node.
const TYPES = { u1: Uint8Array, i1: Int8Array, u2: Uint16Array, u4: Uint32Array };
export function decodeHair(buffer) {
  const dv = new DataView(buffer); if (dv.getUint32(0) !== 0x41485231) throw new Error('hair.bin: wrong header'); // "AHR1"
  const n = dv.getUint32(4, true), meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, n))), v = {};
  for (const [k, [o, c, t]] of Object.entries(meta.views)) v[k] = new TYPES[t](buffer, 8 + n + o, c);
  return { meta, v };
}
const FADE0 = .117 * 255; // fade value of bare skin; triangles wholly below it are never drawn
// Locks are stored as a centreline plus a half-width vector, the under-layer as a plain grid. Everything else follows from those.
export function buildLocks({ meta, v }) {
  const n = meta.cards, R = meta.cardRows, [halves, lines, rows, cell] = meta.shell, cells = Math.ceil((lines - 1) / cell), NS = meta.strips, k16 = meta.extent / 65535;
  let nv = n * R * 3; for (let c = 0; c < lines - 1; c += cell) nv += halves * rows * (Math.min(cell, lines - 1 - c) + 1);
  const pos = new Uint16Array(nv * 3), uv = new Uint16Array(nv * 2), nor = new Int8Array(nv * 4), tan = new Int8Array(nv * 4), ex = new Uint8Array(nv * 4), idx = [], C = meta.centre.map((c, i) => c - meta.origin[i]);
  const unit = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const set = (o, p, N, T, u, w, bright, e) => { for (let k = 0; k < 3; k++) { pos[o * 3 + k] = Math.min(65535, Math.max(0, p[k] / k16)); nor[o * 4 + k] = N[k] * 127; tan[o * 4 + k] = T[k] * 127; } nor[o * 4 + 3] = bright * 127 / 255; uv[o * 2] = u * 65535; uv[o * 2 + 1] = w * 65535; for (let k = 0; k < 4; k++) ex[o * 4 + k] = e[k]; };
  const quad = (a, b, c, d) => { if (Math.max(ex[a * 4 + 2], ex[b * 4 + 2], ex[c * 4 + 2]) > FADE0) idx.push(a, b, c); if (Math.max(ex[c * 4 + 2], ex[b * 4 + 2], ex[d * 4 + 2]) > FADE0) idx.push(c, b, d); };
  let o = 0; const inset = .012;
  for (let i = 0; i < n; i++) {
    const strip = v.cInfo[i * 3], bright = v.cInfo[i * 3 + 1], flex = v.cInfo[i * 3 + 2], P = j => { const a = (i * R + j) * 3; return [v.cMid[a] * k16, v.cMid[a + 1] * k16, v.cMid[a + 2] * k16]; };
    for (let j = 0; j < R; j++) {
      const a = P(Math.max(0, j - 1)), b = P(Math.min(R - 1, j + 1)), p = P(j), T = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]), q = (i * R + j) * 3, S = [0, 1, 2].map(k => v.cSide[q + k] / 127 * meta.sideScale), w = Math.hypot(...S), B = unit(S), N = unit(cross(T, B)), s = .004 + .992 * j / (R - 1), e = (i * R + j) * 7;
      for (let c = -1; c <= 1; c++) set(o + j * 3 + c + 1, p.map((x, k) => x + S[k] * c - N[k] * Math.abs(c) * w * .32), unit(N.map((x, k) => x + B[k] * c * .55)), T, (strip + inset + (c * .5 + .5) * (1 - 2 * inset)) / NS, s, bright, [v.cEx[e + c + 1], v.cEx[e + c + 4], v.cEx[e + 6], flex * s ** 1.3]);
      if (j) for (let c = 0; c < 2; c++) quad(o + (j - 1) * 3 + c, o + j * 3 + c, o + (j - 1) * 3 + c + 1, o + j * 3 + c + 1);
    }
    o += R * 3;
  }
  for (let h = 0; h < halves; h++) {
    const at = (l, j) => { const a = (h * lines * rows + Math.min(lines - 1, Math.max(0, l)) * rows + Math.min(rows - 1, Math.max(0, j))) * 3; return [v.sPos[a] * k16, v.sPos[a + 1] * k16, v.sPos[a + 2] * k16]; }, sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    for (let g = 0; g < cells; g++) {
      const c0 = g * cell, k = Math.min(cell, lines - 1 - c0), W = k + 1;
      for (let j = 0; j < rows; j++) for (let c = 0; c <= k; c++) {
        const p = at(c0 + c, j), T = unit(sub(at(c0 + c, j + 1), at(c0 + c, j - 1))); let N = unit(cross(T, sub(at(c0 + c + 1, j), at(c0 + c - 1, j)))); const r = sub(p, C); if (Math.hypot(...N) < .5) N = unit(r); /* the sheet's lines all start at the whorl: no width there, no cross product */ if (N[0] * r[0] + N[1] * r[1] + N[2] * r[2] < 0) N = N.map(x => -x);
        const f = g % 2 ? 1 - c / k : c / k, e = (h * lines * rows + (c0 + c) * rows + j) * 3; // mirrored cells meet without a seam
        set(o + j * W + c, p, N, T, ((g >> 1) % 2 + inset + f * (1 - 2 * inset)) / NS, .1 + .8 * j / (rows - 1), 128, [v.sEx[e], v.sEx[e + 1], v.sEx[e + 2], 0]);
        if (j && c < k) quad(o + (j - 1) * W + c, o + j * W + c, o + (j - 1) * W + c + 1, o + j * W + c + 1);
      }
      o += rows * W;
    }
  }
  return { pos, uv, nor, tan, ex, idx: new (nv > 65535 ? Uint32Array : Uint16Array)(idx), triangles: idx.length / 3 };
}
const smooth = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };

// Each strand is a centreline; widen it into a ribbon that the vertex shader turns to face the camera.
export function buildRibbons({ meta, v }, share = 1) {
  const R = meta.ribPoints, all = v.rPos.length / 3 / R, n = Math.floor(all * share), V = n * R * 2;
  const pos = new Uint16Array(V * 3), tan = new Int8Array(V * 4), ex = new Uint8Array(V * 4), info = new Uint8Array(V * 4), idx = new (V > 65535 ? Uint32Array : Uint16Array)(n * (R - 1) * 6);
  let i3 = 0;
  for (let q = 0; q < n; q++) {
    const i = q; // the file is shuffled, so any prefix is an even thinning
    for (let j = 0; j < R; j++) {
      const a = (i * R + Math.max(0, j - 1)) * 3, b = (i * R + Math.min(R - 1, j + 1)) * 3, c = (i * R + j) * 3, P = v.rPos;
      const x = P[b] - P[a], y = P[b + 1] - P[a + 1], z = P[b + 2] - P[a + 2], l = 127 / (Math.hypot(x, y, z) || 1), t = j / (R - 1);
      for (let s = 0; s < 2; s++) {
        const o = (q * R + j) * 2 + s;
        pos[o * 3] = P[c]; pos[o * 3 + 1] = P[c + 1]; pos[o * 3 + 2] = P[c + 2];
        tan[o * 4] = x * l; tan[o * 4 + 1] = y * l; tan[o * 4 + 2] = z * l; tan[o * 4 + 3] = s ? 127 : -127;
        ex[o * 4] = v.rEx[(i * R + j) * 2]; ex[o * 4 + 1] = v.rEx[(i * R + j) * 2 + 1]; ex[o * 4 + 2] = t * 255; ex[o * 4 + 3] = v.rInfo[i * 4 + 2] * smooth(0, 1, t) ;
        info[o * 4] = v.rInfo[i * 4]; info[o * 4 + 1] = v.rInfo[i * 4 + 1]; info[o * 4 + 2] = v.rInfo[i * 4 + 3];
      }
      if (j < R - 1) { const k = (q * R + j) * 2; idx[i3++] = k; idx[i3++] = k + 1; idx[i3++] = k + 2; idx[i3++] = k + 2; idx[i3++] = k + 1; idx[i3++] = k + 3; }
    }
  }
  return { pos, tan, ex, info, idx, strands: n, triangles: idx.length / 3 };
}
