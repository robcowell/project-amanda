// Timed phones -> mouth curves, by a small gesture model rather than viseme keyframes.
//
// 1. Jaw height, lip opening (in cm), pucker, funnel and spread are each blended over the neighbouring sounds, every
//    sound with its own strength, lead and lag per channel. Rounding spreads early; /s/ holds the jaw up; /h/ and /k/
//    take the shape of what is around them.
// 2. Lip closure (p b m) and lip-to-teeth contact (f v) are NOT blended: averaging is what leaves lips ajar. They are
//    applied last, as constraints solved against the measured opening of the real mesh (lips.js).
// sample(ms) keeps no state, so the caller may jump, run backwards or pass negative times (the breath before a phrase).
import LIPS from './lips.js';
import { base, isVowel, isPause } from './timing.js';

// target: jaw = jawOpen, gap = cm between the lips at the middle, pucker, funnel, spread.  s: strength per channel (default 1)
const V = {
  AA: { j: .20, g: .74, f: .05 }, AE: { j: .185, g: .72, w: .16 }, AH: { j: .13, g: .54 }, AO: { j: .135, g: .50, p: .24, f: .36 }, OH: { j: .16, g: .62, p: .08, f: .22 },
  EH: { j: .135, g: .57, w: .14 }, ER: { j: .085, g: .40, p: .14, f: .16 }, IH: { j: .075, g: .40, w: .16 }, IY: { j: .05, g: .35, w: .34 }, UH: { j: .07, g: .31, p: .30, f: .14 }, UW: { j: .05, g: .22, p: .68, f: .20 },
};
const GLIDE = { // diphthongs move from one target to another
  AW: [{ j: .19, g: .70, w: .04 }, { j: .08, g: .30, p: .40, f: .16 }], AY: [{ j: .19, g: .72 }, { j: .08, g: .40, w: .22 }], EY: [{ j: .125, g: .52, w: .16 }, { j: .06, g: .36, w: .30 }],
  OW: [{ j: .11, g: .44, p: .12, f: .14 }, { j: .06, g: .23, p: .50, f: .16 }], OY: [{ j: .13, g: .48, p: .24, f: .34 }, { j: .075, g: .38, w: .20 }],
};
const C = {
  S: { j: .025, g: .27, w: .14, s: { j: 1.4, g: .8, w: .35, p: .15, f: .15 } }, SH: { j: .035, g: .38, p: .30, f: .42, s: { j: 1.3, g: .9 } },
  T: { j: .045, g: .29, s: { j: .7, g: .35, p: .06, f: .06, w: .08 } }, L: { j: .07, g: .38, s: { j: .4, g: .3, p: .08, f: .08, w: .06 } }, TH: { j: .09, g: .43, s: { j: .9, g: .7, p: .2, f: .2, w: .15 } },
  K: { j: .07, g: .36, s: { j: .3, g: .14, p: .03, f: .03, w: .03 } }, HH: { j: .08, g: .4, s: { j: .05, g: .05, p: .01, f: .01, w: .01 } },
  Y: { j: .05, g: .33, w: .24, s: { j: .6, g: .6, w: .7, p: .1, f: .1 } }, R: { j: .06, g: .31, p: .20, f: .14, s: { j: .5, g: .6, p: .8, f: .8, w: .5 } }, W: { j: .045, g: .13, p: .70, f: .14, s: { j: .9, g: 1.8, p: 1.7, f: 1.5, w: 1.2 } },
  P: { j: .04, g: .2, s: { j: 1, g: .1, p: .02, f: .04, w: .03 } }, F: { j: .06, g: .22, s: { j: 1.2, g: .6, p: .12, f: .4, w: .08 } },
};
const SAME = { Z: 'S', ZH: 'SH', CH: 'SH', JH: 'SH', D: 'T', N: 'T', DH: 'TH', G: 'K', NG: 'K', B: 'P', M: 'P', V: 'F' };
for (const k in SAME) C[SAME[k]] && (C[k] = C[SAME[k]]);
const CH = ['j', 'g', 'p', 'f', 'w'];
const TIP = { L: [1, 0], T: [.85, 0], D: [.85, 0], N: [.85, 0], S: [.35, 0], Z: [.35, 0], SH: [.22, 0], ZH: [.22, 0], CH: [.5, 0], JH: [.5, 0], TH: [0, .95], DH: [0, .7] }; // tongue: up, out
const LEAD = [38, 40, 95, 80, 45], LAG = [22, 18, 45, 35, 25], SOFT = [21, 18, 30, 26, 24]; // ms, per channel
const HOLD = 40, CLOSE_MS = 82, OPEN_MS = 62, SEALED = -.05, REACH = 380; // HOLD: shut for longer than one frame at 30 a second
const MEET = .27; // share of a ramp for which the lips still, or already, touch: the seal is a little over-closed

/** ms from the start of a p b m to the moment the lips part, learned from her own voice: b lets go a fixed time before the
 *  next sound, p leaves room for its puff of air (never much over 80 ms), and after silence nothing of p is heard until it bursts. */
const burst = (p, d, before) => p === 'M' ? d : clamp(p === 'B' ? d - 22 : !before ? (d > 150 ? d - 85 : 15) : before === 'M' ? Math.min(.5 * d - 4, 45) : d < 100 ? .5 * d + 9 : Math.min(59 + .17 * (d - 100), 80), Math.min(12, d), d);

const smooth = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * x * (x * (6 * x - 15) + 10);
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const pos = x => .5 * (x + Math.sqrt(x * x + 4e-4)); // max(0,x) without the corner
function rng(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

/**
 * @param phones [{p, t0, t1, stress?, word?, burst?}] ms; from timePhones or measured from the voice. Gaps count as pauses.
 *   burst: 0..1, how far through a p or b its lips part, if the voice knows; otherwise worked out from its length.
 * @param opts {seed, amount=1 (openness of vowels, never closures), energy:{stepMs, values 0..1}, durationMs, lips}
 */
export function buildTrack(phones, opts = {}) {
  const { seed = 1, energy = null, lips = LIPS } = opts, amount = clamp(opts.amount ?? 1, .3, 1.6), rand = rng(seed * 7919 + 17);
  const ph = [];
  for (const x of phones || []) { const t0 = +x.t0, t1 = +x.t1; if (t1 > t0 && x.p) ph.push({ ...x, b: base(x.p), t0, t1, stress: x.stress ?? (/[12]$/.test(x.p) ? +String(x.p).slice(-1) : 0) }); }
  ph.sort((a, b) => a.t0 - b.t0);
  const said = ph.filter(x => !isPause(x.b)), end = said.length ? said[said.length - 1].t1 : 0;
  const durationMs = Math.max(opts.durationMs || 0, ph.length ? ph[ph.length - 1].t1 : 0);

  // ---- segments for the blended channels: [t0,t1, value*5, strength*5, softness]
  const seg = [], add = (t0, t1, x, amp, str, soft = 1) => seg.push({ t0, t1, soft, v: Float64Array.of(x.j * amp, (x.g ?? .3) * amp, x.p || 0, x.f || 0, x.w || 0), s: CH.map(c => (x.s ? x.s[c] ?? 1 : 1) * str) });
  const rest = { j: 0, g: 0 }, breath = { j: .022, g: .13, s: { p: .3, f: .3, w: .3 } };
  const quiet = (a, b) => { // lips come together in a pause and part for the breath before speaking again
    const d = b - a; if (d < 60) return;
    // the shape lingers a moment after the sound stops
    if (d > 420) { add(a + 70, b - 270, rest, 1, 1, 1.7); add(b - 270, b, breath, 1, 1, 1.5); } else add(a + Math.min(50, d * .3), b, d > 250 ? { j: .012, g: .05 } : { j: .03, g: .16 }, 1, d > 250 ? 1 : .6, 1.3);
  };
  const lips2 = [], teeth = [], bite = { ...C.F, j: clamp((lips.topRest + .01) / -lips.top.jaw, .04, .1) }; // the jaw brings the lower lip to the teeth's edge
  let prevEnd = null;
  if (said.length) { add(-1e9, said[0].t0 - 270, rest, 1, 1, 1.7); if (/^[PBM]$/.test(said[0].b)) add(said[0].t0 - 270, said[0].t0, rest, 1, 1, 1.4); else add(said[0].t0 - 270, said[0].t0, breath, 1, 1, 1.4); }
  said.forEach((x, i) => {
    if (prevEnd !== null && x.t0 > prevEnd) quiet(prevEnd, x.t0); prevEnd = x.t1;
    const d = x.t1 - x.t0, j = 1 + (rand() - .5) * .14;
    if (isVowel(x.b)) {
      const under = 1 - .42 * Math.exp(-Math.max(0, d - 35) / 65);               // short vowels fall short of their target
      const amp = amount * j * under * (x.stress === 1 ? 1.04 : x.stress === 2 ? .92 : .8), str = (x.stress ? 1.05 : .75) * (1 - .5 * Math.exp(-d / 60));
      const g = GLIDE[x.b];
      if (g) { const m = x.t0 + d * .56; add(x.t0, m, g[0], amp, str * 1.05); add(m, x.t1, g[1], amp, str); }
      else if (x.b === 'AH' && !x.stress) add(x.t0, x.t1, { j: .085, g: .37, s: { p: .15, f: .15, w: .12 } }, amp, str * .7);
      else add(x.t0, x.t1, V[x.b], amp, str);
    } else add(x.t0, x.t1, /^[FV]$/.test(x.b) ? bite : C[x.b] || C.HH, 1, 1);
    if (/^[PBM]$/.test(x.b)) {
      const p = said[i - 1], v = !p || x.t0 - p.t1 > 25 ? 1e3 : isVowel(p.b) ? p.t1 - p.t0 : /^[FV]$/.test(p.b) ? 45 : 1e3, // the sound before that must still be seen
        parts = x.t0 + (x.burst > 0 && x.burst <= 1 ? x.burst * d : burst(x.b, d, p && x.t0 - p.t1 < 8 ? p.b : ''));
      lips2.push({ a: x.t0, b: parts, k: x.b, v });
    } else if (/^[FV]$/.test(x.b)) { let a = x.t0, b = x.t1 - Math.min(12, d * .15); if (b - a < 40) { const m = 40 - (b - a); a -= m / 2; b += m / 2; } teeth.push({ a, b, k: x.b }); }
  });
  // The tongue is quick and only seen through open lips: up behind the teeth, or out between them. TIP leads the sound a
  // little more than it should, because the face itself eases the tongue along.
  const tips = said.filter(x => TIP[x.b]).map(x => { const [up, out] = TIP[x.b], d = x.t1 - x.t0; return { a: x.t0 - 22, b: Math.max(x.t0 - 12, x.t1 - (/^[TD]$/.test(x.b) ? .45 : .2) * d - 28), up, out }; }); let till = -1e9; for (const g of tips) g.till = till = Math.max(till, g.b);
  add(end + 60, 1e9, rest, 1, 1, 2.1);
  seg.sort((a, b) => a.t0 - b.t0);
  let longest = 0; for (const s of seg) if (s.t1 - s.t0 < 1e8) longest = Math.max(longest, s.t1 - s.t0);

  const openBetween = (a, b) => said.some(x => (isVowel(x.b) || x.t1 - x.t0 > 40 && /^(S|Z|SH|ZH|CH|JH)$/.test(x.b)) && x.t0 >= a - 25 && x.t1 <= b + 25); // nor can lips stay shut through the s of "drops by"
  function gates(list, closeMs, openMs) { // merge neighbours nobody opens between, then size the ramps to the room there is
    const o = []; for (const g of list) { const l = o[o.length - 1]; if (l && !openBetween(l.b, g.a) && g.a - l.b < 130) l.b = Math.max(l.b, g.b); else o.push({ ...g }); }
    if (list === lips2) return o;
    o.forEach((g, i) => { const l = o[i - 1], n = o[i + 1]; g.up = l ? clamp((g.a - l.b) * .55, 22, closeMs) : closeMs; g.dn = n ? clamp((n.a - g.b) * .42, 16, openMs) : openMs; });
    return o;
  }
  const seals = gates(lips2, CLOSE_MS, OPEN_MS), bites = gates(teeth, 75, 60);
  // The lips must part as the sound does, so a seal is laid out backwards from its release: a sound too short to be seen
  // shut is shut sooner, never let go later. A short vowel before it still gets its moment.
  seals.forEach((g, i) => {
    const l = seals[i - 1], n = seals[i + 1], hurry = clamp((105 - g.v) / 50, 0, 1);
    g.dn = n ? clamp((n.a - g.b) * .42, 16, OPEN_MS) : OPEN_MS; g.up = l ? clamp((g.a - l.b) * .5, 22, CLOSE_MS) : CLOSE_MS; if (hurry) g.up = Math.min(g.up, Math.max(34, g.v + 8));
    const late = g.a - 10 + 11 * hurry, hold = HOLD - 3 * hurry, open = g.b - 2 + clamp(late + hold - g.b + 2, 0, 8 * hurry), shut = Math.min(late, open - hold);
    g.b = open - MEET * g.dn; g.a = Math.min(g.b, shut + MEET * g.up);
  });
  for (const g of seals) for (const q of bites) { // "obvious", "comfort", "have much": hand over quickly between lip-to-lip and lip-to-teeth
    if (q.a >= g.b - 5 && q.a - g.b < 70) { g.dn = Math.min(g.dn, Math.max(36, q.a - g.b + 26)); q.up = Math.max(q.up, 50); }
    if (g.a >= q.b - 5 && g.a - q.b < 70) { g.up = Math.min(g.up, Math.max(34, g.a - q.b + 22)); }
  }
  const slow = L => L.map(g => ({ ...g, up: Math.max(g.up, 80), dn: Math.max(g.dn, 72) })), sealsSoft = slow(seals), bitesSoft = slow(bites); // rolling and pressing never snap
  const tongueIn = seals.map(g => ({ a: g.a - .5 * g.up, b: g.b + 4, up: 60, dn: 50 }));
  const act = (L, t) => { let m = 0; for (let lo = 0, hi = L.length - 1; lo <= hi;) { const k = (lo + hi) >> 1, g = L[k]; if (t < g.a - g.up) hi = k - 1; else if (t > g.b + g.dn) lo = k + 1; else { for (let i = Math.max(0, k - 1); i <= Math.min(L.length - 1, k + 1); i++) { const q = L[i], v = t < q.a ? smooth((t - q.a + q.up) / q.up) : t > q.b ? smooth((q.b + q.dn - t) / q.dn) : 1; if (v > m) m = v; } break; } } return m; };

  const tongue = (t, k) => { // k: 'up' or 'out'
    let m = 0, i = 0, hi = tips.length; while (i < hi) { const c = (i + hi) >> 1; if (tips[c].till < t - 70) i = c + 1; else hi = c; }
    for (; i < tips.length && tips[i].a - 60 < t; i++) { const g = tips[i]; if (g.b < t - 70) continue; const v = g[k] * (t < g.a ? smooth((t - g.a + 60) / 60) : smooth((g.b + 70 - t) / 70)); if (v > m) m = v; }
    return m;
  };

  // ---- a face is never quite even: a fixed lean plus slow drift
  const lean = (rand() - .5) * .16, ph1 = rand() * 6.28, ph2 = rand() * 6.28, side = rand() < .5 ? -1 : 1;
  const K = lips.k, G0 = lips.rest, TOP = lips.top, nC = G0.length, acc = new Float64Array(5), wt = new Float64Array(5);
  const loud = t => { if (!energy || !energy.values?.length) return 1; const u = clamp(t / energy.stepMs, 0, energy.values.length - 1), i = u | 0, a = energy.values[i], b = energy.values[Math.min(i + 1, energy.values.length - 1)]; return .72 + .5 * clamp(a + (b - a) * (u - i), 0, 1); };

  function first(t) { let lo = 0, hi = seg.length; while (lo < hi) { const m = (lo + hi) >> 1; if (seg[m].t0 < t) lo = m + 1; else hi = m; } return lo; }

  function sample(ms, out = {}) {
    const t = +ms || 0;
    acc.fill(0); wt.fill(1e-7);
    for (let i = first(t - REACH - longest); i < seg.length; i++) blend(seg[i], t) || (i = seg.length);
    if (seg.length && seg[0].t0 < -1e8) blend(seg[0], t);
    let jaw = acc[0] / wt[0], gap = acc[1] / wt[1], pucker = acc[2] / wt[2], funnel = acc[3] / wt[3], spread = acc[4] / wt[4];
    const e = loud(t); jaw *= e; gap *= e;
    const A = act(seals, t), F = act(bites, t) * (1 - A), open = 1 - A;
    // drift, scaled by how much the mouth is doing
    const s = t / 1000, wob = Math.sin(s * 2.1 + ph1) * .5 + Math.sin(s * 3.7 + ph2) * .5, L = 1 + lean + .05 * wob, R = 2 - L, busy = Math.min(1, jaw * 9);

    const As = act(sealsSoft, t), Fs = act(bitesSoft, t); funnel *= 1 - .8 * A; pucker *= 1 - .12 * A; const fu = funnel * (1 - .6 * F), pu = pucker * (1 - .72 * Fs);
    const press = .16 * As * As, rollLo = Math.min(.16, .15 * Fs + .06 * As), rollUp = .07 * As, stretch = spread * .55, smile = spread * .30, dimple = spread * .18 + .05 * A;
    jaw = Math.max(0, jaw);
    // lip opening the jaw and rounding give by themselves, then lips make up the difference
    const own = c => G0[c] + K.jaw[c] * jaw + K.pucker[c] * pu + K.funnel[c] * fu + K.press[c] * press * 2 * .5 + K.rollLo[c] * rollLo + K.rollUp[c] * rollUp + K.smile[c] * smile + K.stretch[c] * stretch + K.dimple[c] * dimple;
    const want = (gap + .5 * SEALED * (1 - Math.min(1, gap / .05))) * (1 - F), diff = (want - own(0)) * (1 - F);
    const part = pos(diff) * open, shut = pos(-diff);
    let up = Math.min(.42, part * .40 / K.up[0]), down = Math.min(.6, part * .60 / K.down[0]), close = shut / -K.close[0];
    if (F > 0) { // lower lip to the edge of the upper teeth; the upper lip just clears them
      up += .13 * F;
      const top = lips.topRest + TOP.jaw * jaw + TOP.pucker * pu + TOP.funnel * fu + TOP.press * press + TOP.smile * smile + TOP.rollLo * rollLo + TOP.close * close + TOP.down * down, miss = .06 - top;
      if (miss > 0) close += F * miss / TOP.close; else down += Math.min(.5, F * miss / TOP.down);
    }
    if (A > 0) { // seal: every slice across the mouth, whatever else is going on
      let need = 0;
      for (let c = 0; c < nC; c++) { const g = own(c) + K.up[c] * up + K.down[c] * down + K.close[c] * close, target = g > SEALED ? g + (SEALED - g) * A : g; need = Math.max(need, (g - target) / -K.close[c]); }
      close += need;
    }
    // the tongue is home before the lips shut on it, and never shows where they are nearly together
    const free = (1 - act(tongueIn, t)) * open * open * (1 - Fs) * smooth((gap - .06) / .2); out.tongueUp = tongue(t, 'up') * free; out.tongueOut = tongue(t, 'out') * free;
    out.jawOpen = clamp(jaw, 0, 1); out.jawLeft = Math.max(0, .022 * busy * wob * side); out.jawRight = Math.max(0, -.022 * busy * wob * side);
    out.mouthClose = clamp(close, 0, 1); out.mouthPucker = clamp(pu, 0, 1); out.mouthFunnel = clamp(fu, 0, 1);
    out.mouthRollLower = rollLo; out.mouthRollUpper = rollUp;
    pair(out, 'mouthSmile', smile, L, R); pair(out, 'mouthDimple', dimple, L, R); pair(out, 'mouthStretch', stretch, R, L); pair(out, 'mouthPress', press, 1, 1);
    pair(out, 'mouthLowerDown', down, L, R); pair(out, 'mouthUpperUp', up, R, L); pair(out, 'cheekPuff', .04 * A * open * 4 + 0, 1, 1);
    return out;
  }
  function blend(g, t) {
    if (g.t0 - t > REACH) return false;
    if (t - g.t1 > REACH) return true;
    for (let c = 0; c < 5; c++) {
      const r = SOFT[c] * g.soft, a = (t - g.t0 + LEAD[c]) / r, b = (g.t1 + LAG[c] - t) / r;
      if (a < -14 || b < -14) continue;
      const w = g.s[c] / ((1 + Math.exp(-a)) * (1 + Math.exp(-b))); acc[c] += w * g.v[c]; wt[c] += w;
    }
    return true;
  }
  const accents = makeAccents(ph, rand);
  return {
    durationMs, /** the lips need this long after the last sound to settle; keep sampling until durationMs + tailMs */ tailMs: 380, sample, accents,
    /** 0..1: how sealed the lips must be now; hand it to seal() after adding an expression */ closure: ms => act(seals, ms), bite: ms => act(bites, ms),
    /** { brow, nod } 0..1 at this moment, from `accents` */
    accent(ms) { let brow = 0, nod = 0; for (const a of accents) { const x = (ms - a.t) / 150; if (x > -2.2 && x < 3) { const w = x < 0 ? Math.exp(-x * x * 1.6) : Math.exp(-x * x * .7); brow = Math.max(brow, a.brow * w); nod = Math.max(nod, a.nod * w); } } return { brow, nod }; },
    seals: seals.map(g => ({ t0: g.a, t1: g.b })),
  };
}
const NAMES = {}; function pair(o, n, v, l, r) { const k = NAMES[n] || (NAMES[n] = [n + '_L', n + '_R']); o[k[0]] = clamp(v * l, 0, 1); o[k[1]] = clamp(v * r, 0, 1); }

/** Curves another layer has added to (a smile, say) made to seal again. Call last, with track.closure(ms). Changes and returns `c`. */
export function seal(c, closure, lips = LIPS) {
  if (!(closure > 0)) return c;
  const K = lips.k, n = lips.rest.length, two = k => ((c[k + '_L'] || 0) + (c[k + '_R'] || 0)) / 2, hi = k => Math.max(c[k + '_L'] || 0, c[k + '_R'] || 0); let need = 0;
  for (let i = 0; i < n; i++) {
    const w = i / (n - 1), at = k => two(k) * (1 - w) + hi(k) * w;
    const g = lips.rest[i] + K.jaw[i] * (c.jawOpen || 0) + K.close[i] * (c.mouthClose || 0) + K.pucker[i] * (c.mouthPucker || 0) + K.funnel[i] * (c.mouthFunnel || 0) + K.press[i] * two('mouthPress') + K.down[i] * at('mouthLowerDown') + K.up[i] * at('mouthUpperUp') + K.smile[i] * at('mouthSmile') + K.stretch[i] * at('mouthStretch') + K.dimple[i] * two('mouthDimple') + K.rollLo[i] * (c.mouthRollLower || 0) + K.rollUp[i] * (c.mouthRollUpper || 0);
    const most = SEALED + (1 - closure) * (.33 + .9 * (1 - closure) ** 2); // part-way shut may still be part-way open
    if (g > most) need = Math.max(need, (g - most) / -K.close[i]);
  }
  c.mouthClose = clamp((c.mouthClose || 0) + need, 0, 1); return c;
}

// One beat on the last stressed word of each phrase, a lighter one on the first, a few between: never every word.
function makeAccents(ph, rand) {
  const out = []; let phrase = [];
  const flush = q => {
    phrase.forEach((x, i) => {
      const last = i === phrase.length - 1, firstOne = i === 0 && phrase.length > 1, gapOk = !out.length || x.t0 - out[out.length - 1].t > 420, k = .85 + rand() * .3;
      if (last) { if (!gapOk) out.pop(); out.push({ t: (x.t0 + x.t1) / 2, brow: (q === '?' ? .8 : q === '!' ? .6 : .25) * k, nod: (q === '?' ? .35 : .75) * k, word: x.word }); }
      else if (gapOk && (firstOne || rand() < .28)) out.push({ t: (x.t0 + x.t1) / 2, brow: (firstOne ? .45 : .2) * k, nod: (firstOne ? .35 : .3) * k, word: x.word });
    }); phrase = [];
  };
  ph.forEach((x, i) => { if (isPause(x.b) || (i && x.t0 - ph[i - 1].t1 > 150)) flush(x.punct); if (x.stress === 1 && isVowel(x.b)) { const l = phrase[phrase.length - 1]; if (l && l.word === x.word && x.word !== undefined) phrase.pop(); phrase.push(x); } });
  flush('.'); return out;
}

/** Phrases spoken back to back as one track: [{ at, track }], `at` in ms, in order. The end of one phrase flows into the
 *  start of the next instead of jumping; closures of either survive the blend. */
export function joinTracks(parts) {
  const tail = parts[parts.length - 1], find = ms => { let k = 0; while (k + 1 < parts.length && parts[k + 1].at <= ms) k++; return k; }, IN = 150;
  const share = (k, ms) => k + 1 < parts.length ? smooth((ms - parts[k + 1].at + IN) / IN) : 0;
  const most = f => ms => { const k = find(ms), a = parts[k], b = parts[k + 1]; return Math.max(a.track[f](ms - a.at), share(k, ms) > .5 ? b.track[f](ms - b.at) : 0); }, closure = most('closure');
  return {
    durationMs: tail ? tail.at + tail.track.durationMs : 0, tailMs: 380, closure, bite: most('bite'),
    accents: parts.flatMap(p => p.track.accents.map(a => ({ ...a, t: a.t + p.at }))), seals: parts.flatMap(p => p.track.seals.map(s => ({ t0: s.t0 + p.at, t1: s.t1 + p.at }))),
    accent(ms) { const k = find(ms), a = parts[k].track.accent(ms - parts[k].at), b = parts[k + 1]?.track.accent(ms - parts[k + 1].at) || a; return { brow: Math.max(a.brow, b.brow), nod: Math.max(a.nod, b.nod) }; },
    sample(ms, out = {}) {
      const k = find(ms), w = share(k, ms); parts[k].track.sample(ms - parts[k].at, out); if (!w) return out;
      const b = parts[k + 1].track.sample(ms - parts[k + 1].at); for (const c in b) out[c] += (b[c] - out[c]) * w;
      return seal(out, closure(ms));
    },
  };
}
