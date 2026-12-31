#!/usr/bin/env node
// How good is the pronouncer?   node tools/mouth/measure_g2p.mjs <work dir>
// Held-out words were kept from the network's training and are not in the lexicon. Any CMUdict variant counts as right.
// Only meaningful after pack_g2p.mjs --measure: the shipped lexicon also holds the common held-out words the network misses.
import { createG2P } from '../../src/mouth/g2p-core.js'; import DATA from '../../src/mouth/g2p-data.js'; import { phonesFor } from '../../src/mouth/phones.js';
import { load, toUS, okStress, okPhones, bare } from './words.mjs';
const D = load(process.argv[2]), g = createG2P(DATA), pc = (a, n) => (100 * a / n).toFixed(1) + '%';
const ed = (a, b) => { const d = b.map((_, i) => i + 1); d.unshift(0); a.forEach((x, i) => { let p = d[0]; d[0] = i + 1; b.forEach((y, j) => { const q = d[j + 1]; d[j + 1] = Math.min(q + 1, d[j] + 1, p + (x !== y)); p = q; }); }); return d[b.length]; };
function score(name, words) { let s = 0, p = 0, e = 0, n = 0; const miss = []; for (const w of words) { const q = g.pron(w), a = okPhones(q, D.cmu[w]); s += okStress(q, D.cmu[w]); p += a; if (!a) miss.push(w); const b = bare(toUS(q)).split(' '); const r = D.cmu[w].map(x => bare(x.split(' ')).split(' ')).map(x => [ed(b, x), x.length]).sort((x, y) => x[0] - y[0])[0]; e += r[0]; n += r[1]; }
  console.log(name.padEnd(34), String(words.length).padStart(6), 'words | sounds right', pc(p, words.length), '| sounds and stress', pc(s, words.length), '| phone errors', pc(e, n)); return miss; }
const held = [...D.held].filter(w => !g.has(w)); score('held out, any (mostly surnames)', held); const f = new Set(D.freq); score('held out, seen in subtitles', held.filter(w => f.has(w)));
console.log('  still wrong:', score('commonest 5,000', D.freq.slice(0, 5000)).slice(0, 40).join(' ')); score('commonest 20,000', D.freq.slice(0, 20000)); score('20,001 to 50,000', D.freq.slice(20000, 50000));
let t = performance.now(), n = 0; for (const w of held.slice(0, 1500)) { g.model(w); n++; } console.log('network', ((performance.now() - t) / n).toFixed(2), 'ms a word;', g.size, 'words in the lexicon');
// British: agreement with Britfone at the level of mouth shapes (weak vowels pooled)
const key = s => s.replace(/\b(IH|AH|IY|UH)\b/g, '@').replace(/@( @)+/g, '@').replace(/@ (?=[LMN]\b)/g, '').replace(/HH W/g, 'W').replace(/T Y\b/g, 'CH').replace(/D Y\b/g, 'JH');
let ok = 0, all = 0; for (const w of D.freq.slice(0, 5000)) { if (!D.brit[w] || w.includes("'")) continue; all++; const a = key(phonesFor(w + ', x').filter(x => x.word === 0 && x.p !== 'SIL').map(x => x.p).join(' ')); ok += D.brit[w].some(r => { const x = r.split(' ').map(q => q.replace(/\d$/, '')); const o = x.filter((q, i) => q !== 'R' || /^[AEIOU]/.test(x[i + 1] || '')); return key(o.join(' ')) === a; }); }
console.log('British, commonest 5,000 in Britfone:', all, 'words, agree', pc(ok, all));
