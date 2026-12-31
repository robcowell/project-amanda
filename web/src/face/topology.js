// One Catmull-Clark step over the skin shell, written down as weights so the graphics card can apply it to moving vertices.
// Everything the renderer draws (skin, gums, teeth, tear film, hairs) is one list of "points", each a weighted sum of cage vertices.
export function buildTopology(F) {
  const { q, qIn, qLac, h, strands } = F, n = h.parts.sockets, nF = q.length / 4, KEY = 32768;
  const eMap = new Map(), eA = [], eB = [], eF = [], fE = new Int32Array(nF * 4).fill(-1);
  for (let f = 0; f < nF; f++) for (let j = 0; j < 4; j++) { const a = q[f * 4 + j], b = q[f * 4 + (j + 1) % 4]; if (a === b) continue; const k = a < b ? a * KEY + b : b * KEY + a; let e = eMap.get(k);
    if (e === undefined) { e = eA.length; eMap.set(k, e); eA.push(a); eB.push(b); eF.push(-1, -1); } fE[f * 4 + j] = e; if (eF[e * 2] < 0) eF[e * 2] = f; else eF[e * 2 + 1] = f; }
  const nE = eA.length, nS = n + nE + nF;
  const idIn = h.ranges.gums[0], idEnd = h.ranges.lac[1], nId = idEnd - idIn, nP = strands.n * strands.pts, total = nS + nId + nP;
  const W = 256, H = Math.ceil(total / W), M = new Map();
  const wt = new Float32Array(total * 16), id = new Int32Array(total * 16);
  const flush = (o) => { let L = [...M].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 16), s = 0; for (const x of L) s += x[1]; L.forEach(([v, w], i) => { id[o * 16 + i] = v; wt[o * 16 + i] = w / s; }); M.clear(); };
  const put = (v, w) => M.set(v, (M.get(v) || 0) + w);
  const fv = (f) => { const a = [q[f * 4], q[f * 4 + 1], q[f * 4 + 2]]; if (q[f * 4 + 3] !== q[f * 4]) a.push(q[f * 4 + 3]); return a; };
  const face = (f, w) => { const a = fv(f); for (const v of a) put(v, w / a.length); };
  const vF = Array.from({ length: n }, () => []), vE = Array.from({ length: n }, () => []);
  for (let f = 0; f < nF; f++) for (const v of fv(f)) vF[v].push(f);
  for (let e = 0; e < nE; e++) { vE[eA[e]].push(e); vE[eB[e]].push(e); }
  const bnd = (e) => eF[e * 2 + 1] < 0;
  for (let v = 0; v < n; v++) { const Es = vE[v], b = Es.filter(bnd);
    if (!Es.length) put(v, 1); else if (b.length === 2) { put(v, .75); for (const e of b) put(eA[e] === v ? eB[e] : eA[e], .125); } else if (b.length > 2) put(v, 1);
    else { const k = Es.length; put(v, (k - 3) / k); for (const f of vF[v]) face(f, 1 / (k * vF[v].length)); for (const e of Es) { put(eA[e], 1 / (k * k)); put(eB[e], 1 / (k * k)); } } flush(v); }
  for (let e = 0; e < nE; e++) { if (bnd(e)) { put(eA[e], .5); put(eB[e], .5); } else { put(eA[e], .25); put(eB[e], .25); face(eF[e * 2], .25); face(eF[e * 2 + 1], .25); } flush(n + e); }
  for (let f = 0; f < nF; f++) { face(f, 1); flush(n + nE + f); }
  for (let i = 0; i < nId; i++) { put(idIn + i, 1); flush(nS + i); }
  const sB = strands.bary, sI = strands.idx; for (let i = 0; i < nP; i++) { const a = sB[i * 2] / 255, b = sB[i * 2 + 1] / 255; put(sI[i * 3], a); put(sI[i * 3 + 1], b); put(sI[i * 3 + 2], Math.max(0, 1 - a - b)); flush(nS + nId + i); }
  // four neighbours in ring order: normal = cross(p0-p2, p1-p3)
  const nb = new Uint32Array(W * H * 4); for (let i = 0; i < total; i++) nb.fill(i, i * 4, i * 4 + 4);
  for (let v = 0; v < n; v++) { const nx = new Map(); let st = -1; const ins = new Set(); for (const f of vF[v]) { let j = 0; while (q[f * 4 + j] !== v) j++; let p = (j + 3) % 4; if (fE[f * 4 + p] < 0) p = (j + 2) % 4; let o = j; if (fE[f * 4 + o] < 0) o = (j + 1) % 4; nx.set(fE[f * 4 + o], fE[f * 4 + p]); ins.add(fE[f * 4 + p]); }
    for (const k of nx.keys()) if (!ins.has(k)) st = k; if (st < 0) st = nx.keys().next().value; const R = []; let c = st; while (c !== undefined && R.length < 16 && !R.includes(c)) { R.push(c); c = nx.get(c); }
    const k = R.length; if (k >= 3) { const cl = !ins.size || ins.has(st) || nx.size === k ; const at = (t) => R[Math.min(k - 1, Math.round(t * (cl ? k : k - 1)))] + n; nb[v * 4] = at(0); nb[v * 4 + 1] = at(.25); nb[v * 4 + 2] = at(.5); nb[v * 4 + 3] = at(.75); } }
  for (let e = 0; e < nE; e++) { const o = (n + e) * 4, f0 = eF[e * 2], f1 = eF[e * 2 + 1]; let j = 0; while (fE[f0 * 4 + j] !== e) j++; const a = q[f0 * 4 + j], b = q[f0 * 4 + (j + 1) % 4]; nb[o] = b; nb[o + 1] = n + nE + f0; nb[o + 2] = a; nb[o + 3] = f1 < 0 ? n + e : n + nE + f1; }
  for (let f = 0; f < nF; f++) { const o = (n + nE + f) * 4, E = [0, 1, 2, 3].map((j) => fE[f * 4 + j]).filter((e) => e >= 0); nb[o] = n + E[0]; nb[o + 1] = n + E[1]; nb[o + 2] = n + E[2]; nb[o + 3] = n + E[3 % E.length]; }
  const near = (Q) => { for (let i = 0; i < Q.length; i += 4) for (let j = 0; j < 4; j++) { const a = Q[i + j], b = Q[i + (j + 1) % 4], c = Q[i + (j + 3) % 4]; if (a === b || a === c) continue; const o = nS + a - idIn; nb[o * 4] = nS + b - idIn; nb[o * 4 + 1] = nS + c - idIn; nb[o * 4 + 2] = nb[o * 4 + 3] = o; } };
  near(qIn); near(qLac);
  // drawn skin: unique (point, uv) pairs
  const key = new Map(), vid = [], uv = [], tri = [], triIn = [], triLo = [], triInLo = [];
  // the light version splits only the big quads in front, where a facet would show; the rest keep their corners (already on the smooth surface)
  const p0 = F.pos, fine = new Uint8Array(nF); for (let f = 0; f < nF; f++) { const v = fv(f); let e = 0, z = 0, y = 0; for (let j = 0; j < v.length; j++) { const a = v[j] * 3, b = v[(j + 1) % v.length] * 3; e += Math.hypot(p0[a] - p0[b], p0[a + 1] - p0[b + 1], p0[a + 2] - p0[b + 2]) / v.length; z += p0[a + 2] / v.length; y += p0[a + 1] / v.length; } fine[f] = e > .24 && z > 2.5 && y > -8 && v.every((x) => x < h.parts.face) ? 1 : 0; }
  const corner = (p, u, w) => { const k = p * 4096 * 4096 + Math.round(u * 2047) * 4096 + Math.round(w * 4095); let i = key.get(k); if (i === undefined) { i = vid.length; key.set(k, i); vid.push(p); uv.push(u, w); } return i; };
  const face0 = h.parts.face;
  for (let f = 0; f < nF; f++) { const vs = fv(f), m = vs.length, U = vs.map((v, j) => F.uvx.get(f * 4 + j) || [F.uv[v * 2], F.uv[v * 2 + 1]]), inside = vs.some((v) => v >= face0), out = inside ? triIn : tri; let cu = 0, cv = 0; for (const x of U) { cu += x[0] / m; cv += x[1] / m; }
    const mid = (a, b) => [(U[a][0] + U[b][0]) / 2, (U[a][1] + U[b][1]) / 2], ed = m === 4 ? [0, 1, 2, 3].map((j) => fE[f * 4 + j]) : [fE[f * 4], fE[f * 4 + 1], fE[f * 4 + 2] >= 0 ? fE[f * 4 + 2] : fE[f * 4 + 3]];
    const c = corner(n + nE + f, cu, cv), lo = inside ? triInLo : triLo, from = out.length, ring = []; let split = fine[f]; for (let j = 0; j < m; j++) { const p = (j + m - 1) % m, a = corner(vs[j], ...U[j]), b = corner(n + ed[j], ...mid(j, (j + 1) % m)), d = corner(n + ed[p], ...mid(p, j)); out.push(a, b, c, a, c, d); const e = ed[j], g = eF[e * 2] === f ? eF[e * 2 + 1] : eF[e * 2]; ring.push(a); if (g >= 0 && fine[g]) { ring.push(b); split ||= 2; } }
    if (split === 1) for (let i = from; i < out.length; i++) lo.push(out[i]); else if (split) for (let i = 0; i < ring.length; i++) lo.push(ring[i], ring[(i + 1) % ring.length], c); else for (let i = 2; i < ring.length; i++) lo.push(ring[0], ring[i - 1], ring[i]); }
  const tw = (Q, o) => { const t = []; for (let i = 0; i < Q.length; i += 4) { t.push(Q[i] + o, Q[i + 1] + o, Q[i + 2] + o); if (Q[i + 3] !== Q[i]) t.push(Q[i] + o, Q[i + 2] + o, Q[i + 3] + o); } return t; };
  // 15 bits of index, 16 of weight, stored as four RGBA32UI layers
  const sten = new Uint32Array(W * H * 16); for (let i = 0; i < total; i++) for (let k = 0; k < 16; k++) { const w = Math.round((wt[i * 16 + k] + .25) / 1.5 * 65535); sten[((k >> 2) * W * H + i) * 4 + (k & 3)] = (id[i * 16 + k] + w * 32768) >>> 0; }
  const apply = (src, c) => { const o = new Float32Array(total * c); for (let i = 0; i < total; i++) for (let k = 0; k < 16; k++) { const w = wt[i * 16 + k]; if (!w) continue; const s = id[i * 16 + k]; for (let j = 0; j < c; j++) o[i * c + j] += w * src[s * c + j]; } return o; };
  const inT = triIn.concat([]); return { W, H, total, nS, nId, nP, idIn, n, nE, sten, nb, vid: Float32Array.from(vid), uv: Float32Array.from(uv), tri: Uint32Array.from(tri), triIn: Uint32Array.from(inT), triLo: Uint32Array.from(triLo), triInLo: Uint32Array.from(triInLo), triMouth: Uint32Array.from(tw(qIn, nS - idIn)), triLac: Uint32Array.from(tw(qLac, nS - idIn)), apply, id, wt, p0: nS + nId };
}
export function pointNormals(P, T, F) { // true rest normals, area weighted, over shell, mouth parts and tear film
  const N = new Float32Array(T.total * 3), acc = (a, b, c) => { const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const i of [a, b, c]) { N[i * 3] += x; N[i * 3 + 1] += y; N[i * 3 + 2] += z; } };
  for (const t of [T.tri, T.triIn]) for (let i = 0; i < t.length; i += 3) acc(T.vid[t[i]], T.vid[t[i + 1]], T.vid[t[i + 2]]);
  for (const t of [T.triMouth, T.triLac]) for (let i = 0; i < t.length; i += 3) acc(t[i], t[i + 1], t[i + 2]);
  for (let i = 0; i < T.p0; i++) { const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1; N[i * 3] /= l; N[i * 3 + 1] /= l; N[i * 3 + 2] /= l; }
  // strands: normal of the first cage vertex's point
  for (let i = 0; i < T.nP; i++) { const o = T.p0 + i, s = F.strands.idx[i * 3]; if (s < T.n) for (let c = 0; c < 3; c++) N[o * 3 + c] = N[s * 3 + c]; else N[o * 3 + 2] = 1; }
  return N;
}
