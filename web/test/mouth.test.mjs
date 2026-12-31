import test from 'node:test'; import assert from 'node:assert/strict';
import { phonesFor, timePhones, buildTrack, joinTracks, seal } from '../src/mouth/index.js';
import { normalise } from '../src/mouth/normalise.js'; import { isVowel, isPause } from '../src/mouth/timing.js';
import { mapCurves } from '../src/face/curvemap.js';
import { loadLips, calibrate } from './mouth-geometry.mjs';

// Amanda's own lips with the shipped table, seen through the face's own curve map; and the generic ICT head with a table of its own.
const W = new Map(), seen = c => Object.fromEntries(mapCurves(c, 0, 0, W, { blinkK: 1 }));
function mesh(name) { const L = loadLips(`./mouth-lips-${name}.json.gz`); if (name === 'ict') return { ...L, lips: calibrate(L) }; return { ...L, gaps: (c, x) => L.gaps(seen(c), x), teeth: c => L.teeth(seen(c)) }; }

const said = s => normalise(s).map(x => x.punct || (x.letter ? x.letter.toUpperCase() + (x.plural ? 's' : '') : x.w)).join(' ');
const ph = (s, o) => phonesFor(s, o).map(x => x.p + (x.stress || '')).join(' ');
const LINES = ['Hello, I am Amanda. What would you like to talk about?', 'Maybe Bob promised to move the five warm apple pies.', 'My mum bought a big bumpy purple pumpkin from the farm shop.',
  'Peter Piper picked a peck of pickled peppers.', 'The number of problems obviously improved by March.', 'Subway map, upbeat bumblebee, hip-bone, cab fare.', 'Very few people have ever loved a foggy February evening.', 'Mmm. Puppy. Mama. Papa.'];

test('numbers, dates, money, times and abbreviations are read as a person would', () => {
  const T = { 'Dr. Patel, 3:30pm on 10 June 2026': 'doctor patel , three thirty P M on the tenth of june twenty twenty six', 'That’s £5.20, or $3.5m': "that's five pounds twenty , or three point five million dollars",
    '£1,299.99': 'one thousand two hundred and ninety nine pounds ninety nine', 'St. John, 21 High St.': 'saint john , twenty one high street .', 'the NHS and NASA': 'the N H S and nasa', 'in the 1990s': 'in the nineteen nineties',
    '020 7946 0958': 'oh two oh , seven nine four six , oh nine five eight', '5-10 kg': 'five to ten kilograms', '2nd, 23rd, 100th': 'second , twenty third , one hundredth', '-3°C': 'minus three degrees celsius', '50% e.g. 1/2': 'fifty percent for example half',
    'rob@x.com': 'rob at X dot com', '5\'9" tall': 'five foot nine tall', 'THIS IS SHOUTED AT YOU': 'this is shouted at you', 'MP3 and TVs': 'M P three and T Vs',
    "Give me a sec. I'll check.": "give me a sec . i'll check .", 'I met Max. He waved.': 'i met max . he waved .', 'Wait a min. Then go.': 'wait a min . then go .', "She's a temp. She said so.": "she's a temp . she said so .", 'One more rep. Then rest.': 'one more rep . then rest .',
    'I like Jan. She sat in the Sun. It rose.': 'i like jan . she sat in the sun . it rose .', 'Only 5 may attend': 'only five may attend', 'DO IT NOW': 'do it now', 'TELL US': 'tell us', 'Is IT down?': 'is I T down ?', 'Gen. Smith, 5 min. walk, Fig. 3, 5 May': 'general smith , five minutes walk , figure three , the fifth of may' };
  for (const k in T) assert.equal(said(k), T[k], k);
});
test('word is the index of the token in the original text', () => {
  const s = 'Pay £5.20 to Dr. Patel by 3:30pm.', n = s.split(/\s+/).length, p = phonesFor(s); let last = 0;
  for (const x of p) { assert.ok(x.word >= last && x.word < n); last = x.word; }
  assert.deepEqual([...new Set(p.map(x => x.word))], [...Array(n).keys()]);
});
test('never throws, never empty for speakable text', () => {
  for (const s of ['', '   ', '😀', '...', '日本語', null, undefined, 'a'.repeat(3000), '\u0000', '<<<>>>', "'''", '1/0', '9'.repeat(60), '#', '-', '£', '£.', "'s", '$1.2.3', '@@', 'zzxq', 'http://', '1:99', '45/45/45'])
    for (const accent of ['gb', 'us']) { const p = phonesFor(s, { accent }); assert.ok(Array.isArray(p)); buildTrack(timePhones(p)).sample(10); if (/[a-z1-9]/i.test(s || '')) assert.ok(p.length, JSON.stringify(s)); }
});
test('British by default, American on request', () => {
  assert.equal(ph('car park'), 'K AA1 P AA1 K'); assert.equal(ph('car park', { accent: 'us' }), 'K AA1 R P AA1 R K');
  assert.match(ph('far away'), /F AA1 R AH W EY1/); assert.equal(ph('hot bath'), 'HH OH1 T B AA1 TH'); assert.equal(ph('schedule'), 'SH EH1 JH UW L');
  assert.match(ph('the apple'), /^DH IY/); assert.match(ph('the pear'), /^DH AH/);
  assert.match(ph('I have read it'), /R EH1 D/); assert.match(ph('I want to read it'), /R IY1 D/);
});
test('durations are believable and fill a known length', () => {
  const p = phonesFor(LINES[0]), t = timePhones(p); const total = t.at(-1).t1, words = LINES[0].split(' ').length;
  assert.ok(words / (total / 60000) > 120 && words / (total / 60000) < 230, 'words a minute ' + words / (total / 60000));
  for (const d of [600, 1500, 3000, 9000]) { const q = timePhones(p, { durationMs: d }); assert.ok(Math.abs(q.at(-1).t1 - d) < 1e-6); q.forEach((x, i) => { assert.ok(x.t1 >= x.t0); if (i) assert.equal(x.t0, q[i - 1].t1); }); }
  assert.ok(Math.abs(timePhones(p, { rate: 2 }).at(-1).t1 - total / 2) < 1);
  const a = timePhones(phonesFor('a cat sat')).filter(x => x.p === 'AE'); assert.ok(a[1].t1 - a[1].t0 > 1.2 * (a[0].t1 - a[0].t0), 'phrase-final lengthening');
});

for (const which of ['amanda', 'ict']) test(`on the ${which} mesh every p b m shuts, every f v meets the teeth, every vowel opens`, () => {
  const L = mesh(which); let n = 0, vowels = 0;
  for (const [r, rate] of [.85, 1, 1.4, 1.8].entries()) LINES.forEach((s, li) => { const smile = (li + r) % 2 ? .3 : 0;
    const t = timePhones(phonesFor(s), { rate }), tr = buildTrack(t, { seed: li, lips: L.lips });
    const at = q => { const c = tr.sample(q); if (smile) { for (const k of ['_L', '_R']) { c['mouthSmile' + k] += smile; c['mouthUpperUp' + k] += .05; } seal(c, tr.closure(q), L.lips); } return c; };
    t.forEach(x => { const d = x.t1 - x.t0, tag = `"${s}" ${x.p}@${x.t0 | 0} rate ${rate} smile ${smile}`;
      if (/^[PBM]$/.test(x.p)) { n++; for (const k of [0, .2, .4]) { const g = Math.max(...L.gaps(at(x.t0 + Math.min(d, 60) * k))); assert.ok(g <= 0, `${tag} open by ${g.toFixed(3)} cm`); } }
      else if (/^[FV]$/.test(x.p) && rate < 1.5) { const T = L.teeth(at((x.t0 + x.t1) / 2)); assert.ok(T.dist < (which === 'ict' ? .13 : .1) && Math.abs(T.lipTop) < .24 + smile * .15, `${tag} lip to teeth ${T.dist.toFixed(2)} height ${T.lipTop.toFixed(2)}`); }
      else if (isVowel(x.p) && rate < 1.5) { vowels++; let m = -1; for (let q = x.t0; q <= x.t1; q += 10) m = Math.max(m, L.gaps(at(q), [0])[0]); assert.ok(m > (x.stress ? .14 : .07), `${tag} ${x.p}${x.stress} opens only ${m.toFixed(2)}`); } });
  });
  assert.ok(n > 150 && vowels > 100);
});
test('closure holds for any neighbours, any length, any frame phase', () => {
  const L = mesh('amanda'), all = 'AA AE AH AO OH AW AY EH ER EY IH IY OW OY UH UW T D N S SH CH K G L R W Y HH F V TH P B M'.split(' '); let i = 0;
  for (const a of all) for (const c of ['P', 'M']) { const b = all[(i * 7 + 3) % all.length], d = [25, 45, 80][i++ % 3];
    const t = [{ p: a, t0: 0, t1: 110 }, { p: c, t0: 110, t1: 110 + d }, { p: b, t0: 110 + d, t1: 220 + d }], tr = buildTrack(t, { seed: i, amount: 1.4 });
    for (const q of [110, 115]) { const g = Math.max(...L.gaps(tr.sample(q))); assert.ok(g <= 0, `${a} ${c} ${b} ${d}ms ${g}`); }
    for (let phase = 0; phase < 33; phase += 11) { let shut = false; for (let q = phase; q < 220 + d; q += 33.4) shut ||= Math.max(...L.gaps(tr.sample(q))) <= .005; assert.ok(shut, `${a} ${c} ${b}: a 30 fps viewer misses it`); } }
});
test('lips start to close 60-100 ms ahead and are shut before the sound', () => {
  const L = mesh('amanda'), tr = buildTrack([{ p: 'AA', t0: 0, t1: 200, stress: 1 }, { p: 'M', t0: 200, t1: 270 }, { p: 'AA', t0: 270, t1: 450, stress: 1 }]);
  const g = q => L.gaps(tr.sample(q), [0])[0], peak = Math.max(...[...Array(200).keys()].map(g)); let start = 200; while (g(start) < peak * .9) start--;
  assert.ok(200 - start >= 50 && 200 - start <= 105, 'starts ' + (200 - start)); assert.ok(g(198) <= 0);
});
test('sample: finite, in range, smooth, stateless, cheap; settles closed', () => {
  const t = timePhones(phonesFor(LINES.join(' '))), tr = buildTrack(t, { seed: 5 }), at = {}; let prev = null, jump = 0;
  for (let q = -300; q < tr.durationMs + 400; q += 4) { const c = tr.sample(q); for (const k in c) { assert.ok(c[k] >= 0 && c[k] <= 1, k + c[k]); if (prev) jump = Math.max(jump, Math.abs(c[k] - prev[k])); } prev = c; if (q % 400 === 0) at[q] = JSON.stringify(c); }
  assert.ok(jump < .065, 'largest step in 4 ms ' + jump); for (const q of Object.keys(at).reverse()) assert.equal(JSON.stringify(tr.sample(+q)), at[q]);
  const L = mesh('amanda'); assert.ok(Math.max(...L.gaps(tr.sample(tr.durationMs + tr.tailMs))) < .06); assert.ok(Math.max(...L.gaps(tr.sample(-1000))) < .06);
  const o = {}, a = performance.now(); for (let i = 0; i < 20000; i++) tr.sample(i % tr.durationMs, o); const us = (performance.now() - a) / 20; assert.ok(us < 60, us + ' us a sample');
});
test('takes measured timings, energy, odd symbols, gaps and rubbish', () => {
  const tr = buildTrack([{ p: 'm', t0: 40, t1: 90 }, { p: 'AA1', t0: 90, t1: 210 }, { p: 'xx', t0: 210, t1: 230 }, { p: 'B', t0: 600, t1: 640 }, { p: 'IY0', t0: 640, t1: 700 }, { p: 'S', t0: 5, t1: 5 }, {}], { energy: { stepMs: 20, values: Array(36).fill(0).map((_, i) => i % 2) } });
  assert.equal(tr.durationMs, 700); assert.ok(tr.sample(150).jawOpen > .05); assert.ok(tr.closure(60) === 1 && tr.closure(615) === 1); buildTrack([]).sample(0); buildTrack().sample(0);
  const loud = v => buildTrack([{ p: 'AA', t0: 0, t1: 200 }], { energy: { stepMs: 100, values: [v, v, v] } }).sample(100).jawOpen; assert.ok(loud(1) > loud(0) * 1.3);
});
test('accents: a few per phrase, on stressed words', () => {
  const t = timePhones(phonesFor(LINES[0])), tr = buildTrack(t); assert.ok(tr.accents.length >= 2 && tr.accents.length <= 7); for (const a of tr.accents) assert.ok(t.some(x => x.stress === 1 && x.t0 <= a.t && x.t1 >= a.t)); assert.ok(tr.accent(tr.accents[0].t).nod > 0);
});
test('phrases joined back to back do not jump, and keep their closures', () => {
  const L = mesh('amanda'), parts = []; let at = 0; const shut = [];
  for (const s of ['Give me the cup', 'Apples are up', 'But maybe I am wrong']) { const t = timePhones(phonesFor(s)), track = buildTrack(t); for (const x of t) if (/^[PBM]$/.test(x.p)) shut.push(at + x.t0 + 5); parts.push({ at, track }); at += track.durationMs; }
  const j = joinTracks(parts); let prev = null, jump = 0; for (let q = -200; q < j.durationMs + 300; q += 4) { const c = j.sample(q); if (prev) for (const k in c) jump = Math.max(jump, Math.abs(c[k] - prev[k])); prev = c; }
  assert.ok(jump < .065, 'jump ' + jump); for (const q of shut) assert.ok(Math.max(...L.gaps(j.sample(q))) <= .002, 'open at ' + q); assert.equal(j.durationMs, at); assert.ok(j.accents.length >= 3);
});
