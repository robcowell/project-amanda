// ARPAbet -> the voice model's symbols. Own work; no espeak anywhere.
// KittenTTS reads IPA letters in the style of a US English phonemiser: stress mark straight before the vowel, a space
// between words, and a space before punctuation. Every symbol remembers which phone it belongs to, so the model's own
// duration for the symbol becomes the time of the phone.

const SYM = '$;:,.!?¡¿—…"«»"" ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyzɑɐɒæɓʙβɔɕçɗɖðʤəɘɚɛɜɝɞɟʄɡɠɢʛɦɧħɥʜɨɪʝɭɬɫɮʟɱɯɰŋɳɲɴøɵɸθœɶʘɹɺɾɻʀʁɽʂʃʈʧʉʊʋⱱʌɣɤʍχʎʏʑʐʒʔʡʕʢǀǁǂǃˈˌːˑʼʴʰʱʲʷˠˤ˞↓↑→↗↘';
export const VOCAB = new Map();
[...SYM].forEach((c, i) => VOCAB.set(c, i)); // a repeated symbol keeps its last index, as the model was trained
const BOS = 0, EOS = 10;

const C = { P: 'p', B: 'b', M: 'm', T: 't', D: 'd', N: 'n', K: 'k', G: 'ɡ', NG: 'ŋ', F: 'f', V: 'v', TH: 'θ', DH: 'ð', S: 's', Z: 'z', SH: 'ʃ', ZH: 'ʒ',
  CH: 'tʃ', JH: 'dʒ', HH: 'h', L: 'l', R: 'ɹ', W: 'w', Y: 'j' };
// LOT is ɔ, which is both the modern southern British sound and a symbol the model knows well; ɒ made "on" sound like "in".
const V = { AA: 'ɑː', AE: 'æ', AO: 'ɔː', OH: 'ɔ', AW: 'aʊ', AY: 'aɪ', EH: 'ɛ', EY: 'eɪ', IH: 'ɪ', OW: 'oʊ', OY: 'ɔɪ', UH: 'ʊ' };
const VOWEL = new Set([...Object.keys(V), 'AH', 'ER', 'IY', 'UW']);
const PUNCT = { ',': ',', ';': ';', ':': ':', '.': '.', '!': '!', '?': '?', '…': '…', '—': '—', '–': '—', '-': '—' };

function symbols(phones, i, us) {
  const x = phones[i], p = x.p, s = x.stress | 0, nx = phones[i + 1], pv = phones[i - 1];
  if (C[p]) {
    // American tapped t and d, only with the American accent: "water", "pretty"
    if (us && p === 'T' && pv && nx && pv.word === x.word && nx.word === x.word && (VOWEL.has(pv.p) || pv.p === 'R') && VOWEL.has(nx.p) && !nx.stress) return 'ɾ';
    if (p === 'Z' && pv && pv.word === x.word && /^(P|T|K|F|TH)$/.test(pv.p)) return 's'; // "what's", "it's"
    return C[p];
  }
  const m = s === 1 ? 'ˈ' : s === 2 ? 'ˌ' : '';
  if (p === 'AH') return m + (s ? 'ʌ' : 'ə');
  if (p === 'ER') return s ? m + 'ɜː' : us ? 'ɚ' : 'ə';
  if (p === 'IY') return m + (s || (nx && nx.word === x.word) ? 'iː' : 'i');
  if (p === 'UW') return m + (s || (nx && nx.word === x.word) ? 'uː' : 'uː');
  return V[p] ? m + V[p] : '';
}

/**
 * phones: [{p, stress, word, punct?}] from the mouth's phonesFor.
 * -> { ids:[int], owner:[int] }; owner[k] is the index of the phone that symbol k belongs to, -1 for the lead-in, and
 *    phones.length for the tail. A space between words belongs to the sound before it.
 */
export function toTokens(phones, { accent = 'gb' } = {}) {
  const us = accent === 'us', ids = [BOS], owner = [-1];
  const put = (str, o) => { for (const c of str) { const k = VOCAB.get(c); if (k !== undefined) { ids.push(k); owner.push(o); } } };
  let last = null, lastPunct = false;
  phones.forEach((x, i) => {
    if (x.p === 'SIL') { put(' ' + (PUNCT[x.punct] || ','), i); last = x.word; lastPunct = true; return; }
    if (i > 0 && (x.word !== last || lastPunct || x.gap)) put(' ', lastPunct ? i - 1 : i - 1);
    put(symbols(phones, i, us), i); last = x.word; lastPunct = false;
  });
  if (phones.length && !lastPunct) put(' ,', phones.length);
  ids.push(EOS, BOS); owner.push(phones.length, phones.length);
  return { ids, owner };
}

/** Model durations (frames per symbol) -> phones with times in ms. Lead-in and tail stay outside the phones. */
export function timesFrom(phones, owner, frames, msPerFrame) {
  const n = phones.length, dur = new Float64Array(n); let lead = 0, tail = 0;
  for (let k = 0; k < owner.length; k++) { const d = Number(frames[k]) * msPerFrame, o = owner[k]; if (o < 0) lead += d; else if (o >= n) tail += d; else dur[o] += d; }
  let t = lead;
  const out = phones.map((x, i) => { const t0 = t; t += dur[i]; return { ...x, t0, t1: t }; });
  return { phones: out, leadMs: lead, tailMs: tail, durationMs: t + tail };
}
