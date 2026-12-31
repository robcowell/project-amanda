// Spelling -> sound for any word: exceptions first, then endings of excepted words, then a small letter-aligned
// network (2-layer bidirectional GRU, 4-bit weights). The data is in g2p-data.js, built by tools/mouth/pack_g2p.mjs.

const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', IDX = new Uint8Array(128); for (let i = 0; i < 64; i++) IDX[A.charCodeAt(i)] = i;
export function createG2P(D) {
  const { H, E, n, cls } = D.net, CLS = cls.map(c => c ? c.split(' ') : []), nC = cls.length; let wp = 0, sp = 0, bp = 0;
  const two = (s, i) => IDX[s.charCodeAt(2 * i)] * 64 + IDX[s.charCodeAt(2 * i + 1)];
  const mat = (r, c) => { const m = new Float64Array(r * c); for (let i = 0; i < r; i++) { const v = two(D.net.s, sp++), s = v ? 2 ** (v * 16 / 4095 - 14) : 0; for (let j = 0; j < c; j++) m[i * c + j] = (IDX[D.net.w.charCodeAt(wp++)] - n) * s; } return m; };
  const vec = r => { const m = new Float64Array(r); for (let i = 0; i < r; i++) m[i] = two(D.net.b, bp++) / 512 - 4; return m; };
  const emb = mat(28, E), gru = [E, 2 * H].map(I => [0, 1].map(() => ({ I, wi: mat(3 * H, I), wh: mat(3 * H, H) }))), wo = mat(nC, 2 * H);
  for (const l of gru) for (const g of l) { g.bi = vec(3 * H); g.bh = vec(3 * H); } const bo = vec(nC);
  // four sums side by side, so the processor need not wait for each addition
  function dot(A, a, B, b, n) { let s = 0, t = 0, u = 0, v = 0; for (const e = a + n; a < e; a += 4, b += 4) { s += A[a] * B[b]; t += A[a + 1] * B[b + 1]; u += A[a + 2] * B[b + 2]; v += A[a + 3] * B[b + 3]; } return s + t + u + v; } // n is a multiple of 4
  const sig = x => 1 / (1 + Math.exp(-x));
  function run(g, X, T, back, out) {
    const h = new Float64Array(H), a = new Float64Array(3 * H), b = new Float64Array(3 * H), I = g.I;
    for (let k = 0; k < T; k++) {
      const t = back ? T - 1 - k : k, x0 = t * I;
      for (let r = 0; r < 3 * H; r++) { a[r] = g.bi[r] + dot(g.wi, r * I, X, x0, I); b[r] = g.bh[r] + dot(g.wh, r * H, h, 0, H); }
      for (let r = 0; r < H; r++) { const R = sig(a[r] + b[r]), Z = sig(a[H + r] + b[H + r]); h[r] = (1 - Z) * Math.tanh(a[2 * H + r] + R * b[2 * H + r]) + Z * h[r]; }
      out.set(h, t * 2 * H + (back ? H : 0));
    }
  }
  /** class index per letter, stress repaired to exactly one primary */
  function classes(w) {
    const T = w.length; let X = new Float64Array(T * E); for (let t = 0; t < T; t++) X.set(emb.subarray((w.charCodeAt(t) - 96) * E, (w.charCodeAt(t) - 95) * E), t * E);
    for (const l of gru) { const Y = new Float64Array(T * 2 * H); run(l[0], X, T, false, Y); run(l[1], X, T, true, Y); X = Y; }
    const L = new Float64Array(T * nC), k = new Int32Array(T);
    for (let t = 0; t < T; t++) { let b = -1e9, lse = 0; for (let c = 0; c < nC; c++) { const s = bo[c] + dot(wo, c * 2 * H, X, t * 2 * H, 2 * H); L[t * nC + c] = s; if (s > b) { b = s; k[t] = c; } } for (let c = 0; c < nC; c++) lse += Math.exp(L[t * nC + c] - b); lse = b + Math.log(lse); for (let c = 0; c < nC; c++) L[t * nC + c] -= lse; }
    const pr = []; for (let t = 0; t < T; t++) if (prim[k[t]]) pr.push(t);
    if (pr.length > 1) { let b = pr[0]; for (const t of pr) if (L[t * nC + k[t]] > L[b * nC + k[b]]) b = t; for (const t of pr) if (t !== b && second[k[t]] >= 0) k[t] = second[k[t]]; }
    else if (!pr.length) { let b = -1e9, bt = -1, bc = 0; for (let t = 0; t < T; t++) if (vow[k[t]]) for (let c = 0; c < nC; c++) if (prim[c]) { const d = L[t * nC + c] - L[t * nC + k[t]]; if (d > b) { b = d; bt = t; bc = c; } } if (bt >= 0) k[bt] = bc; }
    return k;
  }
  const prim = CLS.map(g => g.some(p => p.endsWith('1'))), vow = CLS.map(g => g.some(p => /\d$/.test(p))), second = cls.map(c => cls.indexOf(c.replace(/1/g, '2')));
  const spellOut = (w, k) => { const o = []; for (let t = 0; t < w.length; t++) for (const p of CLS[k[t]]) o.push(p); return o; };
  const model = w => spellOut(w, classes(w));

  // Exceptions. Sorted, front-coded: <shared-prefix letter A-Z><rest of word><edits>, where an edit is <position><class>
  // against the network's own answer, or "!" + phones in full.
  const LEX = new Map(); let prev = '';
  for (const line of D.lex ? D.lex.split('\n') : []) { const m = /^([A-Z])([a-z']*)(.*)$/.exec(line); prev = prev.slice(0, m[1].charCodeAt(0) - 65) + m[2]; LEX.set(prev, m[3]); }
  const PH = D.ph || [], EDIT = D.edit || '';
  function fromLex(w) {
    const e = LEX.get(w); if (e === undefined) return null;
    if (e[0] === '!') return [...e.slice(1)].map(c => PH[EDIT.indexOf(c)]);
    const b = w.replace(/'/g, ''), k = classes(b); for (let i = 0; i < e.length; i += 2) k[e.charCodeAt(i) - 48] = EDIT.indexOf(e[i + 1]); return spellOut(b, k);
  }
  const last = p => p[p.length - 1].replace(/\d$/, ''), UNV = /^(P|T|K|F|TH|S|SH|CH)$/, SIB = /^(S|Z|SH|ZH|CH|JH)$/;
  const S = p => [...p, ...(SIB.test(last(p)) ? ['AH0', 'Z'] : UNV.test(last(p)) ? ['S'] : ['Z'])];
  const ED = p => [...p, ...(/^[TD]$/.test(last(p)) ? ['AH0', 'D'] : UNV.test(last(p)) ? ['T'] : ['D'])];
  /** he + 'll. The l of "he'll" leans on its vowel; "it'd" and "that'll" need one of their own. */
  function joined(b, end) {
    const l = last(b), glide = /^(IY|UW|EY|OW)$/.test(l);
    return [...b, ...{ re: ['ER0'], ve: glide ? ['V'] : ['AH0', 'V'], ll: glide || l === 'AH' ? ['L'] : ['AH0', 'L'], d: /^[TD]$/.test(l) ? ['AH0', 'D'] : ['D'], m: ['M'], t: ['T'] }[end]];
  }
  // The names of units are made of parts, and the parts are regular.
  const PREFIX = { kilo: 'K IH1 L AH0', mega: 'M EH1 G AH0', giga: 'G IH1 G AH0', tera: 'T EH1 R AH0', peta: 'P EH1 T AH0', milli: 'M IH1 L IH0', micro: 'M AY1 K R OW0', nano: 'N AE1 N OW0', pico: 'P IY1 K OW0', centi: 'S EH1 N T IH0', deci: 'D EH1 S IH0', hecto: 'HH EH1 K T OW0' };
  const UNITS = /^(kilo|mega|giga|tera|peta|milli|micro|nano|pico|centi|deci|hecto)((?:gram|gramme|litre|liter|metre|meter|watt|volt|amp|hertz|joule|byte|bit|second|bar|pascal|farad|henry|ohm|mole|newton|tesla|sievert|calorie|electronvolt|pixel|ton|tonne)s?)$/;
  /** endings of an excepted word: if the network misreads "climb" it misreads "climbing" */
  function ending(w) {
    const from = (...c) => { for (const b of c) if (b.length > 1 && LEX.has(b)) return fromLex(b); return null; }; let m, p;
    const stem = s => [s, s + 'e', /(.)\1$/.test(s) ? s.slice(0, -1) : '', /i$/.test(s) ? s.slice(0, -1) + 'y' : ''].filter(Boolean);
    if ((m = /^(.+in)'$/.exec(w))) { const b = pron(m[1] + 'g'); return last(b) === 'NG' ? [...b.slice(0, -1), 'N'] : b; }                 // goin', nothin'
    if ((m = /^(.+)'s?$/.exec(w))) { const b = pron(m[1]); return w.endsWith("'") ? b : S(b); }
    if ((m = /^(.+)'(re|ve|ll|d|m|t)$/.exec(w))) return joined(pron(m[1]), m[2]);
    if ((m = /^mc([a-z]{3,})$/.exec(w))) { const b = pron(m[1]).slice(); if (m[1][0] === 'g') b[0] = 'G'; return ['M', 'AH0', ...(/^[KG]$/.test(b[0]) ? [] : ['K']), ...b]; } // mcbride, mcgregor
    if ((m = UNITS.exec(w))) return [...PREFIX[m[1]].split(' '), ...pron(m[2]).map(x => x.replace('1', '2'))];                    // milliamps, kilojoule
    if ((m = /^(.+)ies$/.exec(w)) && (p = from(m[1] + 'y', m[1] + 'ie'))) return S(p);
    if ((m = /^(.+[^s])s$/.exec(w)) && (p = from(m[1], /(s|x|z|ch|sh)e$/.test(m[1]) ? m[1].slice(0, -1) : ''))) return S(p);
    if ((m = /^(.+)ed$/.exec(w)) && (p = from(...stem(m[1])))) return ED(p);
    if ((m = /^(.+)(ing|er|est|ers|ings|ingly|able)$/.exec(w)) && (p = from(...stem(m[1])))) return [...p, ...{ ing: 'IH0 NG', er: 'ER0', est: 'AH0 S T', ers: 'ER0 Z', ings: 'IH0 NG Z', ingly: 'IH0 NG L IY0', able: 'AH0 B AH0 L' }[m[2]].split(' ')];
    if ((m = /^(.+)(ly|ness|less|ful|ment|ments|man|men|like|ship|hood|day|fully)$/.exec(w)) && (p = from(m[1], /i$/.test(m[1]) ? m[1].slice(0, -1) + 'y' : ''))) return [...(m[2] === 'ly' && last(p) === 'L' ? p.slice(0, -1) : p), ...{ ly: 'L IY0', ness: 'N AH0 S', less: 'L AH0 S', ful: 'F AH0 L', ment: 'M AH0 N T', ments: 'M AH0 N T S', man: 'M AH0 N', men: 'M EH0 N', like: 'L AY2 K', ship: 'SH IH0 P', hood: 'HH UH2 D', day: 'D EY2', fully: 'F AH0 L IY0' }[m[2]].split(' ')];
    if ((m = /^(un|non|re|pre|over|under|out|super|sub|inter|anti)(.{3,})$/.exec(w)) && (p = from(m[2]))) return [...{ un: 'AH0 N', non: 'N OH2 N', re: 'R IY0', pre: 'P R IY0', over: 'OW2 V ER0', under: 'AH2 N D ER0', out: 'AW2 T', super: 'S UW2 P ER0', sub: 'S AH2 B', inter: 'IH2 N T ER0', anti: 'AE2 N T IY0' }[m[1]].split(' '), ...p];
    return null;
  }
  const memo = new Map();
  function pron(w) {
    let p = memo.get(w); if (p) return p;
    p = fromLex(w) || ending(w); if (!p) { const b = w.replace(/[^a-z]/g, ''); p = b ? longWord(b) : ['AH0']; }
    if (!p.length) p = ['AH0']; if (memo.size > 4000) memo.clear(); memo.set(w, p); return p;
  }
  // very long strings (a pasted hash, "aaaaaaaa") are read in pieces so cost stays bounded
  function longWord(b) { if (b.length <= 28) return model(b); const o = []; for (let i = 0; i < Math.min(b.length, 140); i += 20) o.push(...model(b.slice(i, i + 20))); return o; }
  return { pron, joined, model, classes, CLS, has: w => LEX.has(w), size: LEX.size, LEX };
}
