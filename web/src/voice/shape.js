// The last touches to what the model made: level, true phone times, and silence cut to what a pause should be.
import { timesFrom } from './tokens.js';
import { align } from './align.js';
import table from './align-table.js';

const AFTER = { ',': 160, ';': 220, ':': 220, '—': 200, '…': 420, '.': 340, '!': 320, '?': 380 }, BEFORE = 40; // ms of quiet kept around a phrase

/**
 * Loud enough for a phone's own speaker (about -17 LUFS): louder overall, with the peaks eased down ahead of time in 5 ms
 * steps rather than clipped.
 */
export function level(x, gain = 1.75, top = .93, w = 120) {
  const n = Math.ceil(x.length / w) + 1, want = new Float32Array(n).fill(gain), low = new Float32Array(n), g = new Float32Array(n + 1);
  for (let i = 0; i < x.length; i++) { const b = i / w | 0, a = Math.abs(x[i]); if (a * want[b] > top) want[b] = top / a; }
  for (let b = 0; b < n; b++) { let m = gain; for (let k = Math.max(0, b - 4); k <= Math.min(n - 1, b + 4); k++) m = Math.min(m, want[k]); low[b] = m; }
  for (let b = 0; b <= n; b++) { let s = 0, c = 0; for (let k = Math.max(0, b - 4); k <= Math.min(n - 1, b + 3); k++) { s += low[k]; c++; } g[b] = s / c; } // gain at the start of step b
  for (let i = 0; i < x.length; i++) { const b = i / w | 0, f = i / w - b; x[i] *= g[b] + (g[b + 1] - g[b]) * f; }
  return x;
}

/** -> { samples, phones:[{...phone, t0, t1}], durationMs }; the times are where the sounds are in `samples`. */
export function shape(x, phones, owner, frames, { sampleRate = 24000, msPerFrame = 25 } = {}) {
  level(x); const t = align(x, timesFrom(phones, owner, frames, msPerFrame).phones, table).phones, said = t.filter((p) => p.p !== 'SIL'), total = x.length / sampleRate * 1000;
  if (!said.length) return { samples: x, phones: t, durationMs: total };
  // A dying vowel melts into the hush of the pause after it: it ends where it can no longer be heard.
  const w = sampleRate * .005 | 0, quiet = (ms) => { const o = Math.round(ms * sampleRate / 1000); let s = 0; for (let i = o - w; i < o; i++) s += (x[i] || 0) ** 2; return s / w < 1.8e-4; };
  t.forEach((p, i) => { const q = t[i + 1]; if (p.p === 'SIL' || (q && q.p !== 'SIL')) return; while (p.t1 - p.t0 > 40 && quiet(p.t1)) p.t1 -= 5; if (q) q.t0 = p.t1; });
  const from = Math.max(0, said[0].t0 - BEFORE), last = t.at(-1), end = said.at(-1).t1 + (last.p === 'SIL' ? AFTER[last.punct] ?? 160 : 60);
  const at = (ms) => Math.round(ms * sampleRate / 1000), sound = x.slice(at(from), at(end)), fade = Math.min(sound.length, sampleRate * .008 | 0);
  for (let i = 0; i < fade; i++) { sound[i] *= i / fade; sound[sound.length - 1 - i] *= i / fade; }
  const samples = new Float32Array(at(end) - at(from)), durationMs = samples.length / sampleRate * 1000; samples.set(sound); // the pause after it may be longer than what was made: the rest is silence
  return { samples, durationMs, phones: t.map((p) => ({ ...p, t0: Math.max(0, p.t0 - from), t1: p === last && p.p === 'SIL' ? durationMs : Math.min(durationMs, p.t1 - from) })) };
}
