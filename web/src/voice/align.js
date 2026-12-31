// Where each phone really is in the sound. The model says how long it gave each symbol, but what is heard runs about
// 70 ms ahead of that, and the last sound of a phrase is credited with the silence after it. So the model's durations
// are the starting point, and a small forced alignment against the sound itself settles the boundaries.
// The table in align-table.js was learned by tools/voice/train-align.mjs from this same voice.

export const HOP = 120, WIN = 480, N = 512, STEP = 5, LEAD_MS = 70;   // 24 kHz: 5 ms steps, 20 ms window
const EDGES = [60, 180, 320, 480, 700, 1000, 1400, 1900, 2500, 3300, 4400, 6000, 9500]; export const DIM = (EDGES.length - 1) * 2 + 1;
const SPLIT = new Set(['P', 'T', 'K', 'B', 'D', 'G', 'CH', 'JH']);    // shut, then let go
export const statesOf = (p) => (SPLIT.has(p) ? [p + '<', p + '>'] : [p]);

const hann = Float32Array.from({ length: WIN }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / (WIN - 1)));
const cos = Float64Array.from({ length: N / 2 }, (_, i) => Math.cos(2 * Math.PI * i / N)), sin = Float64Array.from({ length: N / 2 }, (_, i) => -Math.sin(2 * Math.PI * i / N));
const rev = Uint16Array.from({ length: N }, (_, i) => { let r = 0; for (let b = 0; b < 9; b++) if (i & 1 << b) r |= 256 >> b; return r; });
function fft(re, im) {
  for (let i = 0; i < N; i++) if (rev[i] > i) { const t = re[i]; re[i] = re[rev[i]]; re[rev[i]] = t; }
  for (let s = 2; s <= N; s <<= 1) { const h = s >> 1, st = N / s; for (let i = 0; i < N; i += s) for (let k = 0; k < h; k++) { const c = cos[k * st], d = sin[k * st], a = i + k, b = a + h, x = re[b] * c - im[b] * d, y = re[b] * d + im[b] * c; re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y; } }
}

/** Band levels in units of 10 dB below the loud parts, their slopes, and overall level: DIM numbers for every 5 ms. */
export function features(x) {
  const T = Math.max(1, Math.ceil(x.length / HOP)), B = EDGES.length - 1, e = new Float32Array(T * (B + 1)), bin = EDGES.map((f) => Math.round(f * N / 24000)), re = new Float64Array(N), im = new Float64Array(N);
  for (let t = 0; t < T; t++) {
    const s = t * HOP + HOP / 2 - WIN / 2; re.fill(0); im.fill(0); for (let i = 0; i < WIN; i++) re[i] = (x[s + i] || 0) * hann[i];
    fft(re, im); let all = 0;
    for (let b = 0; b < B; b++) { let p = 0; for (let k = bin[b]; k < bin[b + 1]; k++) p += re[k] * re[k] + im[k] * im[k]; all += p; e[t * (B + 1) + b] = Math.log10(p / (bin[b + 1] - bin[b]) + 1e-6); }
    e[t * (B + 1) + B] = Math.log10(all / 100 + 1e-6);
  }
  const lv = []; for (let t = 0; t < T; t++) lv.push(e[t * (B + 1) + B]); lv.sort((a, b) => a - b); const top = lv[Math.floor(T * .92)], f = new Float32Array(T * DIM);
  for (let t = 0; t < T; t++) for (let b = 0; b <= B; b++) {
    const v = Math.max(-6, e[t * (B + 1) + b] - top); f[t * DIM + b] = v;
    if (b < B) { const p = Math.max(0, t - 2), n = Math.min(T - 1, t + 2); f[t * DIM + B + 1 + b] = Math.max(-6, e[n * (B + 1) + b] - top) - Math.max(-6, e[p * (B + 1) + b] - top); }
  }
  return { f, T };
}

/**
 * phones: [{p, t0, t1}] in ms by the model's durations. table: { state: { m:[], v:[], g } }.
 * -> { phones with corrected t0/t1, states:[[name, from, to]] in 5 ms steps }
 */
export function align(x, phones, table, feats = features(x)) {
  const { f, T } = feats, S = []; const push = (name, o, a, b, least) => S.push({ name, o, a: Math.max(0, Math.floor(a / STEP)), b: Math.min(T, Math.ceil(b / STEP)), least });
  push('SIL', -1, 0, (phones[0]?.t0 ?? 0) + 150, 0);
  phones.forEach((p, i) => {
    const pause = p.p === 'SIL', before = phones[i - 1]?.p === 'SIL', a = p.t0 - LEAD_MS - (pause ? Math.max(130, (phones[i - 1]?.t1 - phones[i - 1]?.t0) * .85 || 0) : before ? 170 : 110), b = p.t1 - LEAD_MS + 110, st = statesOf(p.p);
    st.forEach((s, k) => push(s, i, a, b, pause ? 0 : st.length > 1 ? (k ? 2 : 3) : 5));
  });
  push('SIL', phones.length, (phones.at(-1)?.t0 ?? 0) - LEAD_MS - 100, T * STEP, 0);
  for (let k = 1; k < S.length; k++) { S[k].a = Math.max(S[k].a, S[k - 1].a); } for (let k = S.length - 2; k >= 0; k--) S[k].b = Math.min(S[k].b, S[k + 1].b); S[0].a = 0; S.at(-1).b = T;
  const K = S.length, cum = S.map((s) => { const c = new Float64Array(s.b - s.a + 1), g = table[s.name] ?? table.AH; for (let t = s.a; t < s.b; t++) { let q = g.g; for (let d = 0; d < DIM; d++) { const z = f[t * DIM + d] - g.m[d]; q += z * z / g.v[d]; } c[t - s.a + 1] = c[t - s.a] + Math.min(q, 90); } return c; });
  // best[k][t]: least cost with states 0..k covering frames 0..t
  let prev = new Float64Array(T + 1).fill(Infinity); prev[0] = 0; const from = [];
  for (let k = 0; k < K; k++) {
    const s = S[k], c = cum[k], cur = new Float64Array(T + 1).fill(Infinity), back = new Int32Array(T + 1).fill(-1); let bv = Infinity, bi = -1; const ph = s.o >= 0 && s.o < phones.length ? phones[s.o] : null, share = ph ? ((ph.t1 - ph.t0) / STEP) / statesOf(ph.p).length : 0;
    for (let e = s.a; e <= s.b; e++) {
      const i = e - s.least; if (i >= s.a && prev[i] < Infinity) { const v = prev[i] - c[i - s.a]; if (v < bv) { bv = v; bi = i; } }
      if (bi >= 0) { // a gentle pull towards the model's own boundary keeps weak contrasts honest
        const want = ph ? (ph.t0 - LEAD_MS) / STEP + share * (statesOf(ph.p).indexOf(s.name) + 1) : e, off = ph?.p === 'SIL' || phones[s.o + 1]?.p === 'SIL' || !ph ? 0 : (e - want) / 6; cur[e] = bv + c[e - s.a] + off * off * 2; back[e] = bi;
      }
    }
    from.push(back); prev = cur;
  }
  if (!(prev[T] < Infinity)) return { phones: phones.map((p) => ({ ...p, t0: Math.max(0, p.t0 - LEAD_MS), t1: Math.max(0, p.t1 - LEAD_MS) })), states: null };
  const states = []; for (let k = K - 1, e = T; k >= 0; k--) { const b = from[k][e]; states[k] = [S[k].name, b, e, S[k].o]; e = b; }
  const out = phones.map((p) => ({ ...p })); for (const o of out) o.t0 = Infinity; for (const [, a, b, o] of states) if (out[o]) { out[o].t0 = Math.min(out[o].t0, a * STEP); out[o].t1 = b * STEP; }
  return { phones: out, states };
}
