// Words -> phones: weak forms, words whose sound depends on their neighbours, British differences, then g2p.js.
import { normalise, setKnown } from './normalise.js';
import { lookup, joined, has } from './g2p.js';
import { BRITISH } from './british.js';
import { base, isVowel, isPause } from './timing.js';
setKnown(has);

const LETTER = { a: 'EY1', b: 'B IY1', c: 'S IY1', d: 'D IY1', e: 'IY1', f: 'EH1 F', g: 'JH IY1', h: 'EY1 CH', i: 'AY1', j: 'JH EY1', k: 'K EY1', l: 'EH1 L', m: 'EH1 M', n: 'EH1 N', o: 'OW1', p: 'P IY1', q: 'K Y UW1', r: 'AA1 R', s: 'EH1 S', t: 'T IY1', u: 'Y UW1', v: 'V IY1', w: 'D AH1 B AH0 L Y UW0', x: 'EH1 K S', y: 'W AY1', z: 'Z EH1 D' };
// Function words in their everyday weak, unstressed form. "the", "to", "a" depend on what follows; see below.
const WEAK = {
  and: 'AH0 N D', or: 'AO0 R', but: 'B AH0 T', of: 'AH0 V', for: 'F ER0', from: 'F R AH0 M', at: 'AH0 T', as: 'AH0 Z', than: 'DH AH0 N', that: 'DH AH0 T',
  in: 'IH0 N', on: 'OH0 N', by: 'B AY0', with: 'W IH0 DH', is: 'IH0 Z', it: 'IH0 T', its: 'IH0 T S', "it's": 'IH0 T S', if: 'IH0 F', am: 'AE0 M', are: 'AA0 R', was: 'W AH0 Z', were: 'W ER0', be: 'B IY0', been: 'B IY0 N',
  has: 'HH AE0 Z', have: 'HH AE0 V', had: 'HH AE0 D', do: 'D UW0', does: 'D AH0 Z', can: 'K AH0 N', could: 'K UH0 D', would: 'W UH0 D', should: 'SH UH0 D', will: 'W IH0 L', shall: 'SH AH0 L', must: 'M AH0 S T',
  i: 'AY0', you: 'Y UW0', he: 'HH IY0', she: 'SH IY0', we: 'W IY0', they: 'DH EY0', me: 'M IY0', him: 'HH IH0 M', her: 'HH ER0', us: 'AH0 S', them: 'DH AH0 M', my: 'M AY0', your: 'Y AO0 R', his: 'HH IH0 Z', our: 'AW0 ER0', their: 'DH EH0 R',
  "i'm": 'AY0 M', "i've": 'AY0 V', "i'll": 'AY0 L', "i'd": 'AY0 D', "you're": 'Y AO0 R', "you've": 'Y UW0 V', "you'll": 'Y UW0 L', "we're": 'W IH0 R', "we've": 'W IY0 V', "we'll": 'W IY0 L', "they're": 'DH EH0 R', "that's": 'DH AE0 T S', "there's": 'DH EH0 R Z', "he's": 'HH IY0 Z', "she's": 'SH IY0 Z',
  there: 'DH EH0 R', so: 'S OW0', some: 'S AH0 M', any: 'EH0 N IY0', into: 'IH0 N T UW0', upon: 'AH0 P OH0 N', n: 'AH0 N', "'n'": 'AH0 N', "'em": 'AH0 M', "'til": 'T IH0 L', "'cause": 'K AH0 Z', "'bout": 'B AW1 T', "'tis": 'T IH1 Z', "'twas": 'T W OH1 Z',
};
// At the end of a phrase, or alone, these take their full form and a beat of their own.
const STRONG = { at: 'AE1 T', for: 'F AO1 R', of: 'OH1 V', to: 'T UW1', can: 'K AE1 N', from: 'F R OH1 M', was: 'W OH1 Z', as: 'AE1 Z', a: 'AH0', the: 'DH AH0', them: 'DH EH1 M', than: 'DH AE1 N', that: 'DH AE1 T', her: 'HH ER1', were: 'W ER1', shall: 'SH AE1 L', and: 'AE1 N D', us: 'AH1 S', some: 'S AH1 M', our: 'AW1 ER0' };

// Words whose sound depends on their job. Cheap neighbour tests, own work.
const DET = /^(the|a|an|this|that|my|your|his|her|its|our|their|no|any|some|of|for|new|old|good|great|personal|criminal|world|broken|track|every|each|in|on|with)$/;
const TOBE = /^(to|will|would|can|could|should|must|may|might|i|you|we|they|please|not|don't|didn't|doesn't|let's|and|who|cannot|can't|won't)$/;
const HAVE = /^(have|has|had|i've|you've|we've|they've|was|were|been|be|is|are|being|i'd|he'd|she'd|already|never|just|got|it's|having|well)$/;
const nounVerb = (n, v) => (p, x) => TOBE.test(p) && !DET.test(p) ? v : DET.test(p) || !TOBE.test(p) ? n : v;
const HOMO = {
  read: (p, x, pp, rest) => / (yesterday|last (night|week|month|year)|ago|once) /.test(rest) && p !== 'to' || HAVE.test(p) || HAVE.test(pp) && !/^to$/.test(p) || /^(yesterday|she|he)$/.test(p) ? 'R EH1 D' : 'R IY1 D',
  live: (p, x) => /^(music|show|shows|stream|streams|streaming|audio|video|event|events|performance|coverage|update|updates|demo|chat|broadcast|band|wire|television|tv|on|from|feed|captions)$/.test(x) && !TOBE.test(p) || /^(go|goes|going|went|is|it's|are|was|now)$/.test(p) ? 'L AY1 V' : 'L IH1 V',
  lives: (p, x) => /^(our|their|your|of|many|people's|save|saved|two|three|nine|some|these|those|the|other|own|better)$/.test(p) ? 'L AY1 V Z' : 'L IH1 V Z',
  that: (p, x) => p && !/^(and|but|so|is|was|do|about|like|of|for|at|with|by|on|in|to|after|before)$/.test(p) && /^(i|i'm|i've|i'd|i'll|you|you're|he|she|he's|she's|we|we're|they|they're|it|it's|the|a|an|my|your|his|her|our|their|this|there|people|some)$/.test(x) ? 'DH AH0 T' : 'DH AE1 T',
  close: (p, x) => /^(so|very|too|how|that|pretty|quite|really|as|is|was|are|were|a|get|gets|getting|got|came|come|stay|stayed|be|been|my|sit|stand|not)$/.test(p) || /^(to|friend|friends|by|enough|up|together|call|range|family)$/.test(x) ? 'K L OW1 S' : 'K L OW1 Z',
  use: (p, x) => DET.test(p) && p !== 'that' || /^(of|cases?)$/.test(x) ? 'Y UW1 S' : 'Y UW1 Z',
  used: (p, x) => x === 'to' ? 'Y UW1 S T' : 'Y UW1 Z D',
  house: (p) => p === 'to' && 0 ? 'HH AW1 Z' : 'HH AW1 S', excuse: (p) => DET.test(p) ? 'IH0 K S K Y UW1 S' : 'IH0 K S K Y UW1 Z',
  record: nounVerb('R EH1 K ER0 D', 'R IH0 K AO1 R D'), present: (p, x) => TOBE.test(p) && /^(the|a|an|this|my|our|your|his|her|their|it|you)$/.test(x) ? 'P R IH0 Z EH1 N T' : 'P R EH1 Z AH0 N T',
  object: nounVerb('OH1 B JH EH0 K T', 'AH0 B JH EH1 K T'), project: nounVerb('P R OH1 JH EH0 K T', 'P R AH0 JH EH1 K T'), content: (p) => /^(be|am|is|are|was|were|feel|felt|quite|very|perfectly)$/.test(p) ? 'K AH0 N T EH1 N T' : 'K OH1 N T EH0 N T',
  contract: nounVerb('K OH1 N T R AE0 K T', 'K AH0 N T R AE1 K T'), conduct: nounVerb('K OH1 N D AH0 K T', 'K AH0 N D AH1 K T'), conflict: nounVerb('K OH1 N F L IH0 K T', 'K AH0 N F L IH1 K T'), contrast: nounVerb('K OH1 N T R AE0 S T', 'K AH0 N T R AE1 S T'),
  permit: nounVerb('P ER1 M IH0 T', 'P ER0 M IH1 T'), produce: (p) => /^(the|fresh|local|organic|farm)$/.test(p) ? 'P R OH1 D UW0 S' : 'P R AH0 D UW1 S', refuse: () => 'R IH0 F Y UW1 Z', subject: () => 'S AH1 B JH IH0 K T', suspect: nounVerb('S AH1 S P EH0 K T', 'S AH0 S P EH1 K T'),
  desert: () => 'D EH1 Z ER0 T', perfect: (p, x) => p === 'to' ? 'P ER0 F EH1 K T' : 'P ER1 F IH0 K T', separate: (p, x) => TOBE.test(p) ? 'S EH1 P ER0 EY2 T' : 'S EH1 P R AH0 T', estimate: (p) => TOBE.test(p) ? 'EH1 S T AH0 M EY2 T' : 'EH1 S T AH0 M AH0 T',
  lead: (p, x) => /^(pipe|pipes|poisoning|paint)$/.test(x) ? 'L EH1 D' : 'L IY1 D', wind: (p, x) => p === 'to' || /^(up|down)$/.test(x) ? 'W AY1 N D' : 'W IH1 N D', tear: (p, x) => /^(a|single)$/.test(p) && x !== 'in' ? 'T IH1 R' : TOBE.test(p) || /^(up|down|apart|in|it)$/.test(x) ? 'T EH1 R' : 'T IH1 R', tears: () => 'T IH1 R Z',
  minute: () => 'M IH1 N AH0 T', bow: (p, x) => /^(to|will|take)$/.test(p) || x === 'down' ? 'B AW1' : 'B OW1', wound: (p, x) => x === 'up' || x === 'down' ? 'W AW1 N D' : 'W UW1 N D', does: (p) => 0, polish: (p, x) => 'P OH1 L IH0 SH', august: () => 'AO1 G AH0 S T',
  increase: nounVerb('IH1 N K R IY0 S', 'IH0 N K R IY1 S'), decrease: nounVerb('D IY1 K R IY0 S', 'D IH0 K R IY1 S'), upset: () => 'AH0 P S EH1 T', invalid: () => 'IH0 N V AE1 L IH0 D', abuse: nounVerb('AH0 B Y UW1 S', 'AH0 B Y UW1 Z'), graduate: (p) => TOBE.test(p) ? 'G R AE1 JH UW0 EY2 T' : 'G R AE1 JH UW0 AH0 T', moderate: (p) => TOBE.test(p) ? 'M OH1 D ER0 EY2 T' : 'M OH1 D ER0 AH0 T',
};
const S_END = /^(P|T|K|F|TH)$/, SIB = /^(S|Z|SH|ZH|CH|JH)$/;
export function addS(ph) { const l = base(ph[ph.length - 1]); return [...ph, ...(SIB.test(l) ? ['AH0', 'Z'] : S_END.test(l) ? ['S'] : ['Z'])]; }

/**
 * English text -> [{ p, stress, word, punct? }].
 * p is stress-free ARPAbet plus 'OH' (the British LOT vowel; accent 'us' gives AA) and 'SIL' for a pause, which carries `punct`.
 * `word` is the index of the whitespace-separated token in the original text.
 */
export function phonesFor(text, { accent = 'gb' } = {}) {
  const items = normalise(text), out = [], gb = accent !== 'us';
  const say = w => { // British words by whole word or stem, then the general pronouncer
    if (gb) { const e = BRITISH.get(w); if (e) return e; const m = /^(.+?)('?s)$/.exec(w), b = m && BRITISH.get(m[1]); if (b) return addS(b); const j = /^(.+)'(ll|ve|re|d)$/.exec(w); if (j && !has(w)) return joined(say(j[1]), j[2]); }
    const p = lookup(w); if (!gb || p.length < 5) return p;
    const s = p.join(' '); // organisation AY Z, testimony AH N IY
    return /[AI]H0 Z EY1 SH AH0 N|OW2 N IY0$/.test(s) ? s.replace(/[AI]H0 Z EY1 SH AH0 N/, 'AY0 Z EY1 SH AH0 N').replace(/OW2 N IY0$/, 'AH0 N IY0').split(' ') : p;
  };
  const at = (i, d) => { const x = items[i + d]; return x && x.w || ''; };
  for (let i = 0; i < items.length; i++) {
    const x = items[i];
    if (x.punct) { if (out.length && out[out.length - 1].p !== 'SIL') out.push({ p: 'SIL', stress: 0, word: x.word, punct: x.punct }); continue; }
    let ph;
    if (x.letter) {
      const nl = items[i + 1], lastOfRun = !(nl && nl.letter);
      ph = LETTER[x.letter].split(' '); if (!lastOfRun) ph = ph.map(p => p.replace('1', '2'));
      if (x.plural) ph = addS(ph);
    } else {
      const w = x.w, h = Object.hasOwn(HOMO, w) && HOMO[w](at(i, -1), at(i, 1), at(i, -2), ' ' + [1, 2, 3, 4, 5].map(d => at(i, d)).join(' ') + ' ');
      const end = i === items.length - 1 || !!items[i + 1].punct;
      if (h) ph = h.split(' ');
      else if (end && Object.hasOwn(STRONG, w)) ph = STRONG[w].split(' ');
      else if (w === 'the' || w === 'to' || w === 'a') ph = null;
      else if (Object.hasOwn(WEAK, w)) { ph = WEAK[w].split(' '); if (end) ph = strengthen(ph); }
      else ph = say(w);
    }
    if (ph === null) { // "the apple" DH IY, "the pear" DH AH
      const nx = items[i + 1], v = nx && isV(nx.letter ? LETTER[nx.letter].split(' ')[0] : (WEAK[nx.w]?.split(' ') || say(nx.w))[0].replace(/\d$/, ''));
      ph = x.w === 'the' ? ['DH', v ? 'IY0' : 'AH0'] : x.w === 'to' ? ['T', v ? 'UW0' : 'AH0'] : ['AH0'];
    }
    for (const p of ph) out.push({ p: base(p), stress: /[012]$/.test(p) ? +p.slice(-1) : 0, word: x.word, n: i });
  }
  while (out.length && out[0].p === 'SIL') out.shift();
  const res = gb ? british(out) : american(out);
  for (const q of res) delete q.n;
  return res;
}
function strengthen(ph) { let done = 0; return ph.map(p => !done && /0$/.test(p) ? (done = 1, p.replace('0', '1')) : p); }
const US = { OH: 'AA', OQ: 'AO', BA: 'AE', AR: 'EH', HR: 'ER', YU: 'UW', QA: 'AA', SQ: 'EH' };
function american(a) { for (const x of a) x.p = US[x.p] || x.p; return a; }
const GB = { OQ: 'OH', BA: 'AA', AR: 'AE', QA: 'AO' }, isV = p => isVowel(p) || /^(OQ|BA|AR|HR|QA|SQ|YU)$/.test(p);
/** Non-rhotic: R goes unless a vowel follows (so "far away" keeps its linking R); near/square/cure become a glide to schwa. */
export function british(a) {
  const o = [];
  for (let i = 0; i < a.length; i++) {
    const x = a[i], nx = a[i + 1], beforeV = nx && isV(nx.p);
    if (x.p === 'HR') { o.push({ ...x, p: 'AH' }, { ...x, p: 'R', stress: 0 }); continue; }       // hurry, courage
    if (x.p === 'YU') { o.push({ ...x, p: 'Y', stress: 0 }, { ...x, p: 'UW' }); continue; }        // new, student
    if (x.p === 'SQ') { o.push({ ...x, p: 'EH' }, { ...x, p: 'AH', stress: 0 }); continue; }       // parent, area
    x.p = GB[x.p] || x.p;
    if ((x.p === 'UH' || x.p === 'UW') && nx?.p === 'R' && nx.n === x.n) x.p = 'AO';               // during, tour
    // -ary, -ery, -ory: "library", "category" keep only a murmur
    if ((x.p === 'EH' || x.p === 'AO') && x.stress !== 1 && nx?.p === 'R' && a[i + 2]?.p === 'IY' && a[i + 2].n === x.n && a[i - 2]?.n === x.n && a[i + 3]?.n !== x.n) { x.p = 'AH'; x.stress = 0; }
    if (x.p === 'ER') { o.push(x.stress ? x : { ...x, p: 'AH' }); if (beforeV) o.push({ ...x, p: 'R', stress: 0 }); continue; }
    if (x.p === 'R' && !beforeV) {
      const v = o[o.length - 1];
      if (v && v.word === x.word && isVowel(v.p)) {
        if (v.p === 'IY') v.p = 'IH';
        if (v.p === 'UH' || v.p === 'UW') v.p = 'AO';
        if (/^(IH|EH|AY|AW|AE)$/.test(v.p) && !(v.p === 'EH' && !v.stress)) o.push({ ...x, p: 'AH', stress: 0 });
      }
      continue;
    }
    o.push(x);
  }
  return o;
}
