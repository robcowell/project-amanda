// Measures the mouth opening on real mesh triangles: at each upright slice across the mouth, the lowest point of the
// upper lip minus the highest point of the lower lip. Deliberately shares nothing with the solver in src/mouth.
import fs from 'node:fs';
import { gunzipSync } from 'node:zlib';
export function loadLips(name) {
  const j = JSON.parse(gunzipSync(fs.readFileSync(new URL(name, import.meta.url))));
  const F = s => { const b = Buffer.from(s, 'base64'); return Float32Array.from(new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), v => v / 2000); };
  const base = F(j.pos), d = Object.fromEntries(Object.entries(j.d).map(([k, v]) => [k, F(v)])), P = new Float32Array(base.length);
  const edges = T => { const s = new Set(); for (const t of T) for (let k = 0; k < 3; k++) { const a = t[k], b = t[(k + 1) % 3]; s.add(a < b ? a * 65536 + b : b * 65536 + a); } return Int32Array.from([...s].flatMap(v => [Math.floor(v / 65536), v % 65536])); };
  const up = edges(j.upper), lo = edges(j.lower), tv = [...new Set(j.teeth.flat())], lv = [...new Set(j.lower.flat())];
  const pose = c => { P.set(base); for (const k in c) { const w = c[k], D = d[k]; if (w && D) for (let i = 0; i < P.length; i++) P[i] += w * D[i]; } return P; };
  function edge(E, x0, sgn) { let best = -Infinity, z = 0; for (let k = 0; k < E.length; k += 2) { const a = E[k] * 3, b = E[k + 1] * 3, xa = P[a] - x0, xb = P[b] - x0; if (xa * xb > 0 || xa === xb) continue; const t = xa / (xa - xb), y = sgn * (P[a + 1] + t * (P[b + 1] - P[a + 1])); if (y > best) { best = y; z = P[a + 2] + t * (P[b + 2] - P[a + 2]); } } return [sgn * best, z]; }
  const COLS = [-1.4, -1, -.5, 0, .5, 1, 1.4];
  /** signed cm per slice; <=0 is shut, very negative is one lip through the other */
  const gaps = (c, cols = COLS) => { pose(c); return cols.map(x => edge(up, x, -1)[0] - edge(lo, x, 1)[0]); };
  const rest = gaps({});
  const toothEdge = Math.min(...tv.filter(i => Math.abs(base[3 * i]) < .5).map(i => base[3 * i + 1]));
  return { gaps, rest, COLS, toothEdge,
    /** widest visible opening, cm */ open: c => Math.max(...gaps(c)),
    /** lower lip to upper incisors, cm (closest vertices), and how much of the teeth shows above the lower lip */
    teeth(c) { pose(c); let m = 1e9; for (const i of tv) if (Math.abs(P[3 * i]) < .7 && P[3 * i + 1] < toothEdge + .5) for (const k of lv) { const h = Math.hypot(P[3 * i] - P[3 * k], P[3 * i + 1] - P[3 * k + 1], P[3 * i + 2] - P[3 * k + 2]); if (h < m) m = h; } const [y, z] = edge(lo, 0, 1), [yu] = edge(up, 0, -1); return { dist: m, lipTop: y - toothEdge, lipZ: z, upperLip: yu - toothEdge }; } };
}

/** Opening per unit of each curve, slice by slice: what src/mouth/lips.js holds and buildTrack({ lips }) takes. */
export function calibrate(L) {
  const cols = [0, .5, 1, 1.4], g = c => { const a = L.gaps(c, cols), b = L.gaps(c, cols.map(x => -x)); return a.map((v, i) => Math.max(v, b[i])); }, r = v => +v.toFixed(4), two = (n, w) => ({ [n + '_L']: w, [n + '_R']: w });
  const CH = { jaw: ['jawOpen', .1], close: ['mouthClose', .1], pucker: ['mouthPucker', .4], funnel: ['mouthFunnel', .25], press: ['mouthPress', .25, 2], down: ['mouthLowerDown', .3, 2], up: ['mouthUpperUp', .3, 2], smile: ['mouthSmile', .3, 2], stretch: ['mouthStretch', .3, 2], dimple: ['mouthDimple', .3, 2], rollLo: ['mouthRollLower', .25], rollUp: ['mouthRollUpper', .15] };
  // measured from a slightly open mouth, so the lips' edges are not yet hidden behind one another
  const b = { jawOpen: .15 }, gb = g(b), tb = L.teeth(b).lipTop, k = {}, top = {};
  for (const [n, [c, w, s]] of Object.entries(CH)) { const q = s ? { ...b, ...two(c, w) } : { ...b, [c]: (b[c] || 0) + w }, h = g(q); k[n] = h.map((v, i) => r((v - gb[i]) / w)); top[n] = r((L.teeth(q).lipTop - tb) / w); }
  return { rest: g({}).map(r), k, topRest: r(L.teeth({}).lipTop), top };
}
