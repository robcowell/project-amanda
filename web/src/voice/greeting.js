// A few hello lines, made beforehand with the same voice, so her first word waits for nothing.
import { tokensOf } from './phrases.js';

const key = (s) => tokensOf(s).join(' ').toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '');

export class GreetingVoice {
  constructor({ base, player, order = Math.random() }) { Object.assign(this, { base, player, order }); this.kind = 'greeting'; this.exact = true; this.group = 'samples'; this.lines = []; this.state = 'idle'; }
  async load() {
    try {
      const r = await fetch(this.base + 'greetings.json'); if (!r.ok) throw new Error(String(r.status)); const j = await r.json();
      const got = await Promise.all(j.lines.map(async (l) => { try { return { ...l, ...(await decode(await (await ok(fetch(this.base + l.file))).arrayBuffer(), l, j.sampleRate)) }; } catch { return null; } }));
      this.lines = got.filter(Boolean); const k = Math.floor(this.order * this.lines.length); this.lines.push(...this.lines.splice(0, k)); // a different hello each visit
      this.state = this.lines.length ? 'ready' : 'dead';
    } catch { this.state = 'dead'; }
  }
  get usable() { return this.state === 'ready' && !!this.player.Ctx; }
  has(text) { const k = key(text); return this.lines.some((l) => key(l.text) === k); }
  say(u, sink) {
    const l = this.lines.find((x) => key(x.text) === key(u.text)); if (!l) return sink.fail({ code: 'failed', message: 'no such greeting' });
    const phones = l.phones.map(([p, stress, word, t0, t1, punct]) => ({ p, stress, word, t0, t1, ...(punct && { punct }) }));
    sink.plan([{ phones, word: 0 }]); sink.sound(0, l.samples, l.rate, phones, l.durationMs);
  }
  drop() {}
  dispose() { this.lines = []; }
}
const ok = async (p) => { const r = await p; if (!r.ok) throw new Error(String(r.status)); return r; };

/** Browsers disagree on how much of an mp3's padding they strip, so the first loud moment is lined up with the stored one. */
async function decode(bytes, line, rate) {
  const O = globalThis.OfflineAudioContext ?? globalThis.webkitOfflineAudioContext; let c;
  try { c = new O(1, 1, rate); } catch { c = new O(1, 1, 44100); }
  const b = await new Promise((y, n) => { const p = c.decodeAudioData(bytes, y, n); p?.catch?.(n); });
  const x = b.getChannelData(0), sr = b.sampleRate, off = Math.round(onsetOf(x, sr) - line.onsetMs * sr / 1000), out = new Float32Array(Math.round(line.durationMs * sr / 1000));
  for (let i = 0; i < out.length; i++) out[i] = x[i + off] ?? 0;
  return { samples: out, rate: sr };
}
/** Sample at which 5 ms windows first reach a tenth of the loudest one. */
export function onsetOf(x, sr) {
  const w = Math.round(sr * .005), e = []; for (let i = 0; i + w <= x.length; i += w) { let s = 0; for (let k = i; k < i + w; k++) s += x[k] * x[k]; e.push(Math.sqrt(s / w)); }
  let top = 0; for (const v of e) top = Math.max(top, v); return Math.max(0, e.findIndex((v) => v > top * .1)) * w;
}
