// Text -> the pieces that are made and spoken one after another, and how much of a text was heard.

const HARD = /[.!?…]["')\]”’]*$/, SOFT = /[,;:—–]["')\]”’]*$/;
export const tokensOf = (text) => String(text).split(/\s+/).filter(Boolean);

const JOIN = /^(and|but|so|because|when|while|if|unless|until|before|after|although|though|which|who|where|or|than|as)$/i; // people draw breath before these
const TITLE = /^(mr|mrs|ms|dr|prof|st|vs|e\.g|i\.e)\.$/i, SHORTEST = 8, MOST = 90, CPS = 16;   // letters she gets through in a second

/** How good a place to pause after word k: 3 end of a sentence, 2 comma, 1 before a joining word, 0 not at all. */
const breakAfter = (t, k) => HARD.test(t[k]) && !TITLE.test(t[k]) ? 3 : SOFT.test(t[k]) ? 2 : t[k + 1] && JOIN.test(t[k + 1]) && !JOIN.test(t[k]) ? 1 : 0;

/**
 * -> [{ text, word }], `word` being the index of its first word.
 * ahead: seconds of sound already waiting to be played; rtf: seconds of work per second of speech.
 * With nothing playing, the first piece is the shortest that a person might say in one breath, because it alone decides
 * when she starts. Each later piece is as long as can be made while what is already there plays, and never long: a piece in
 * the making cannot be called off, so after an interruption the next answer waits for it.
 */
export function splitPhrases(text, { ahead = 0, rtf = .5 } = {}) {
  const t = tokensOf(text), out = []; let from = 0;
  while (from < t.length) {
    const quick = !out.length && ahead < .2, room = Math.min(55, Math.max(24, (ahead + .35) / Math.max(.15, rtf) * CPS));
    let n = 0, end = -1, weak = -1, k = from;
    for (; k < t.length; k++) {
      n += t[k].length + 1; const b = k === t.length - 1 ? 3 : breakAfter(t, k), far = n > (quick ? 0 : room);
      if (n > MOST && k > from) { k--; break; }
      if (far && end >= 0 && !quick) break;
      if (b >= 2 && (n > SHORTEST || k === t.length - 1)) { end = k; if (far) break; }
      else if (b === 1 && k - from >= 2 && t.length - k > 3 && n >= 18) { if (quick || n <= room || weak < 0) weak = k; if (quick || n > room + 12) break; }
    }
    if (!quick && weak > end && end >= 0 && t.slice(from, end + 1).join(' ').length < 24) end = weak; // a lone "Honestly," is only worth it when she is in a hurry
    if (end < 0) end = weak >= 0 ? weak : Math.min(k, t.length - 1);
    if (t.length - 1 - end === 1 && t[t.length - 1].length < 4) end = t.length - 1; // never leave a scrap behind
    const p = t.slice(from, end + 1).join(' '), s = p.length / CPS + .3; out.push({ text: p, word: from }); from = end + 1; ahead = Math.max(0, ahead - rtf * s) + s;
  }
  return out;
}

/** Times of the written words, from timed phones. One entry per whitespace-separated word, silent ones included. */
export function wordTimes(count, phones) {
  const w = Array.from({ length: count }, () => null);
  for (const p of phones) if (p.p !== 'SIL' && w[p.word] !== undefined) { const x = w[p.word]; if (x) x.t1 = p.t1; else w[p.word] = { t0: p.t0, t1: p.t1 }; }
  let at = 0; for (let i = 0; i < count; i++) { if (w[i]) at = w[i].t1; else w[i] = { t0: at, t1: at, silent: true }; }
  return w;
}

/** The words whose sound had finished by `ms`. The last sliver of a word is not needed to have heard it. */
export function heardUpTo(text, words, ms) {
  const t = tokensOf(text); let n = 0;
  while (n < t.length && words[n] && (words[n].silent ? n > 0 && words[n].t1 <= ms : words[n].t1 - Math.min(40, (words[n].t1 - words[n].t0) * .2) <= ms)) n++;
  return t.slice(0, n).join(' ');
}
