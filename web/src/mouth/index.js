// The mouth: text -> sounds -> times -> lip, jaw and cheek curves. No dependencies, nothing to load or wait for.
//
//   const phones = phonesFor('Hello Bob.', { accent: 'gb' });   // or 'us'
//     [{ p: 'HH', stress: 0, word: 0 }, ... { p: 'SIL', punct: '.', ... }]
//     p     ARPAbet without the stress digit, plus 'OH' (the British vowel of "hot") and 'SIL' for a pause.
//           British output is non-rhotic: near = IH AH, square = EH AH, "far away" keeps its linking R.
//     word  index of the whitespace-separated token in the text given, so "£5.20" is several words with one index.
//   const timed  = timePhones(phones, { durationMs, rate });     // adds t0, t1 in ms; or bring the voice's own times
//     burst  0..1, optional on p and b: how far through the sound the lips part. A voice that has measured it should give it.
//   const track  = buildTrack(timed, { seed, energy: { stepMs, values }, amount, durationMs, lips });
//     track.sample(ms, out?)    curves 0..1. Stateless: any order, and before 0 (lips part for the breath) or after the end.
//                               ARKit names, plus tongueUp (tip behind the teeth) and tongueOut (between them) for a face that has a tongue.
//     track.durationMs, tailMs  keep sampling for tailMs after the end or the lips snap shut
//     track.closure(ms)         0..1, how firmly p b m hold the lips shut now
//     track.accents, accent(ms) { brow, nod } 0..1 on stressed words
//   joinTracks([{ at, track }]) several phrases as one track, without a jump between them
//   seal(curves, closure)      shut the lips again after an expression has been added on top
export { phonesFor } from './phones.js';
export { timePhones, PAUSE } from './timing.js';
export { buildTrack, joinTracks, seal } from './track.js';
