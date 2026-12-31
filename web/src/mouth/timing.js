// Phone durations. A compact Klatt-style rule model (own numbers, in the range published for read British and
// American English): inherent duration, shrunk towards a floor by stress, cluster and position, stretched before a
// pause, then scaled so that short closures give up less time than vowels when the total is known.

//            inherent, floor (ms, at rate 1)
const D = {
  AA: [150, 70], AE: [130, 65], AH: [95, 45], AO: [150, 70], OH: [115, 60], AW: [185, 90], AY: [180, 90], EH: [110, 58], ER: [150, 75],
  EY: [160, 80], IH: [88, 45], IY: [120, 55], OW: [165, 80], OY: [200, 100], UH: [90, 50], UW: [125, 60],
  P: [88, 58], B: [72, 50], M: [72, 48], T: [72, 40], D: [58, 34], N: [62, 38], K: [82, 50], G: [68, 44], NG: [74, 46],
  F: [98, 60], V: [62, 42], TH: [88, 50], DH: [42, 26], S: [104, 62], Z: [80, 48], SH: [110, 66], ZH: [78, 48], CH: [118, 76], JH: [92, 60],
  HH: [58, 30], L: [62, 38], R: [60, 36], W: [62, 40], Y: [52, 32],
};
export const PAUSE = { ',': 230, ';': 330, '…': 480, '.': 520, '!': 520, '?': 560 };
const VOWEL = new Set('AA AE AH AO OH AW AY EH ER EY IH IY OW OY UH UW'.split(' '));
const VOICED = new Set('B D G V DH Z ZH JH'.split(' '));
export const base = p => String(p || '').toUpperCase().replace(/\d$/, '');
export const isVowel = p => VOWEL.has(base(p));
export const isPause = p => { const b = base(p); return !D[b]; };

const BURST = { P: .68, B: .72 }; // how far through a p or b the lips let go, when the voice has not said

/** phones -> [{p,stress,word,punct?,t0,t1,burst?}] in ms. `durationMs` is the whole length including inner pauses. */
export function timePhones(phones, { durationMs, rate = 1, leadMs = 0 } = {}) {
  const n = phones.length, dur = new Float64Array(n), fl = new Float64Array(n);
  let lastVowelToPause = false;
  for (let i = n - 1; i >= 0; i--) {
    const x = phones[i], b = base(x.p), d = D[b];
    if (!d) { dur[i] = i === n - 1 ? 0 : PAUSE[x.punct] ?? 200; fl[i] = dur[i] * .25; lastVowelToPause = true; continue; }
    if (i === n - 1) lastVowelToPause = true;
    const st = x.stress ?? (/[12]$/.test(x.p) ? +x.p.slice(-1) : 0), nx = phones[i + 1], pv = phones[i - 1];
    const wordEnd = !nx || nx.word !== x.word || isPause(nx.p), wordStart = !pv || pv.word !== x.word || isPause(pv.p);
    let k = 1;
    if (VOWEL.has(b)) {
      k = st === 1 ? 1.08 : st === 2 ? .88 : .58;
      if (b === 'AH' && !st) k = .55;
      if (nx && !isPause(nx.p) && !VOWEL.has(base(nx.p)) && !wordEnd) k *= VOICED.has(base(nx.p)) ? 1.1 : /^(P|T|K|F|S|TH|SH|CH)$/.test(base(nx.p)) ? .85 : .97;
      if (!wordEnd) { let v = 0; for (let j = i + 1; j < n && phones[j].word === x.word && !isPause(phones[j].p); j++) if (VOWEL.has(base(phones[j].p))) v++; if (v) k *= v > 1 ? .8 : .88; } // polysyllabic shortening
      if (lastVowelToPause) k *= st || b !== 'AH' ? 1.45 : 1.6;
    } else {
      const cl = (nx && !wordEnd && !isPause(nx.p) && !VOWEL.has(base(nx.p))) || (pv && !wordStart && !isPause(pv.p) && !VOWEL.has(base(pv.p)));
      if (cl) k *= .78;
      if (wordStart) k *= 1.1; else if (!wordEnd) k *= .9;
      if (lastVowelToPause) k *= 1.25; // consonants after the last vowel before a pause
      if (nx && base(nx.p) === b && !isPause(nx.p)) k *= .6;
    }
    fl[i] = d[1] * (VOWEL.has(b) && !st ? .7 : 1); dur[i] = fl[i] + (Math.max(d[0] * k, fl[i]) - fl[i]);
    if (VOWEL.has(b)) lastVowelToPause = false;
  }
  if (durationMs > 0) fit(dur, fl, durationMs); else if (rate !== 1) { let s = 0; for (const v of dur) s += v; fit(dur, fl, s / Math.max(.2, rate)); }
  const out = new Array(n); let t = leadMs;
  for (let i = 0; i < n; i++) { const t0 = t; t += dur[i]; out[i] = { ...phones[i], t0, t1: t }; const b = BURST[base(phones[i].p)]; if (b) out[i].burst = b; }
  return out;
}
// Shorter: take from what each phone has above its floor first, then scale everything. Longer: stretch vowels and pauses most.
function fit(dur, fl, want) {
  let s = 0, f = 0; for (let i = 0; i < dur.length; i++) { s += dur[i]; f += fl[i]; }
  if (!s) return;
  if (want < s) { if (want >= f) { const k = (want - f) / (s - f || 1); for (let i = 0; i < dur.length; i++) dur[i] = fl[i] + (dur[i] - fl[i]) * k; } else for (let i = 0; i < dur.length; i++) dur[i] = fl[i] * want / f; return; }
  let e = 0; for (let i = 0; i < dur.length; i++) e += dur[i] - fl[i] * .5; const k = (want - s) / e; for (let i = 0; i < dur.length; i++) dur[i] += (dur[i] - fl[i] * .5) * k;
}
