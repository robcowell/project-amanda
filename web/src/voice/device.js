// The voice that lives on the phone: KittenTTS nano v0.8 in a Worker. Real samples, and the time of each phone from the
// model's own durations, settled against the sound (align.js), so it is known rather than guessed.
import { phonesFor, timePhones } from '../mouth/index.js';
import { isVowel } from '../mouth/timing.js';
import { toTokens } from './tokens.js';
import { splitPhrases } from './phrases.js';

export const ACCENT = 'gb', PRIOR = .95; // about 175 words a minute in replies, Rosie being a quick talker. Bella at 125 to 130 was heard as slow; 175 was chosen by ear
// Longest stretch, in 25 ms frames, that the model may give to a pause; it likes the best part of a second before a phrase.
const LEAD = 3, TAIL = 1, PAUSE = { ',': 9, ';': 11, ':': 11, '—': 11, '…': 16, '.': 16, '!': 16, '?': 16 }, LAST = 1;
// The last sound before a pause is credited with much of the silence too. She is inaudible well before this. At the very end
// it is held tighter, because silence takes as long to make as speech and shape.js can add it for nothing.
const FINAL = { vowel: 15, other: 10 }, END = { vowel: 10, other: 6 };
const PACE = { concerned: .94, considering: .95, serious: .95, uncertain: .96, surprised: 1.04, enthusiastic: 1.06 };

/** text -> what the model needs, plus the phones that its answer will put times on. */
export function deviceInput(text, { rate = 1, preset } = {}) {
  const phones = phonesFor(text, { accent: ACCENT }), { ids, owner } = toTokens(phones, { accent: ACCENT }), n = phones.length;
  const min = ids.map(() => 1), max = ids.map(() => 1e4);
  owner.forEach((o, k) => {
    if (o < 0) max[k] = LEAD; else if (o >= n) max[k] = TAIL;
    else if (phones[o].p !== 'SIL') { if (o === n - 1 || phones[o + 1].p === 'SIL') max[k] = (o >= n - 2 ? END : FINAL)[isVowel(phones[o].p) ? 'vowel' : 'other']; } else max[k] = o === n - 1 ? LAST : PAUSE[phones[o].punct] ?? 9;
  });
  return { phones, owner, input: { ids, min, max, speed: PRIOR * rate * (PACE[preset] ?? 1), chars: text.length } };
}

export class DeviceVoice {
  constructor({ base, player, rate = 1, onProgress = () => {}, onState = () => {}, WorkerImpl = globalThis.Worker, tooSlow = .95, loadMs = 120000 }) {
    Object.assign(this, { base, player, rate, onProgress, onState, WorkerImpl, tooSlow, loadMs });
    this.kind = 'device'; this.exact = true; this.group = 'samples'; this.state = 'idle'; this.jobs = new Map(); this.key = 0; this.stats = {}; this.waiting = []; this.scale = 1.09;
    if (!WorkerImpl || !globalThis.WebAssembly || !globalThis.DecompressionStream || !player.Ctx) this.fail('not supported by this browser');
    else if (globalThis.navigator?.connection?.saveData) this.fail('data saver is on');
    else if (globalThis.navigator?.deviceMemory && navigator.deviceMemory < 2) this.fail('too little memory');
  }
  fail(why) { if (this.state === 'dead') return; this.state = 'dead'; this.stats.why = why; this.worker?.terminate(); this.worker = null; clearTimeout(this.timer); const j = [...this.jobs.values()]; this.jobs.clear(); this.waiting = []; for (const x of new Set(j.map((x) => x.job))) x.fail(why); this.onState(this); }
  get usable() { return this.state !== 'dead'; }

  async load() {
    if (this.state !== 'idle') return; this.state = 'loading';
    try {
      const r = await fetch(this.base + 'voice.json', { cache: 'no-cache' }); if (!r.ok) throw new Error('voice.json: ' + r.status); const manifest = await r.json();
      const go = (w) => { this.worker = w; w.onmessage = ({ data }) => { this.alive = true; this.heard(data); }; w.onerror = (e) => this.stumbled(e, go); this.begin(manifest); };
      this.timer = setTimeout(() => this.state === 'loading' && this.fail('took too long to arrive'), this.loadMs);
      let w; try { w = new this.WorkerImpl(this.base + 'voice-worker.js'); } catch { w = null; }
      if (w) go(w); else await this.stumbled({}, go);
    } catch (e) { this.fail(String(e.message ?? e)); }
  }
  begin(manifest) { this.worker.postMessage({ type: 'load', base: new URL(this.base, globalThis.document?.baseURI ?? 'http://x/').href, manifest }); }
  /** Some pages forbid a worker from a file but allow one from a blob; the refusal usually comes as an error event. Tried once. */
  async stumbled(e, go) {
    if (this.alive || this.viaBlob || this.state === 'dead') return this.fail('worker: ' + (e.message || 'would not start'));
    this.viaBlob = true; this.worker?.terminate();
    try { const r = await fetch(this.base + 'voice-worker.js'); if (!r.ok) throw new Error('voice-worker.js: ' + r.status); const src = await r.text(); if (this.state !== 'dead') go(new this.WorkerImpl(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })))); } catch (x) { this.fail(String(x.message ?? x)); }
  }
  heard(m) {
    if (m.type === 'progress') { this.stats.loaded = m.loaded; this.stats.total = m.total; this.onProgress(m.loaded / m.total); }
    else if (m.type === 'ready') {
      clearTimeout(this.timer); Object.assign(this.stats, { fetchMs: m.fetchMs, buildMs: m.buildMs, warmMs: m.warmMs, rtf: m.rtf, heapMB: m.heapMB }); this.sampleRate = m.sampleRate;
      if (m.rtf > this.tooSlow) return this.fail(`this phone is too slow for it (${m.rtf.toFixed(2)} s per second of speech)`);
      this.state = 'ready'; try { deviceInput('Hello there.'); } catch { /* only to have the dictionary open before it is needed */ } this.onState(this); this.next();
    } else if (m.type === 'said') {
      this.making = 0; this.next();
      const x = this.jobs.get(m.key); if (!x) return; this.jobs.delete(m.key);
      if (x.guess > 300) this.scale += .3 * (Math.min(1.8, Math.max(.6, m.durationMs / x.guess)) - this.scale); // learn how long she takes
      this.stats.rtf = m.ms / m.durationMs; this.stats.lastMs = m.ms; this.stats.alignMs = m.alignMs; this.stats.heapMB = m.heapMB;
      x.job.part(x.k, m.samples, this.sampleRate, m.phones, m.durationMs);
    } else if (m.type === 'error') { if (m.key === undefined) return this.fail(m.message); this.making = 0; const x = this.jobs.get(m.key); if (x) { this.dropJob(x.job); x.job.fail(m.message); } this.next(); }
  }
  /** One piece at a time: a busy worker does not read its messages, so a cancelled piece it already holds would still be made. */
  next() { if (this.making || this.state !== 'ready') return; const x = this.waiting.shift(); if (!x) return; this.making = x.key; this.worker.postMessage({ type: 'say', key: x.key, phones: x.phones, owner: x.owner, ...x.input }); }

  /** u.parts must exist before the first sound, so they are laid out now with estimated times and corrected as made. */
  say(u, sink) {
    const ahead = this.player.ahead() + [...this.jobs.values()].reduce((s, x) => s + x.input.chars / 16, 0);
    const parts = splitPhrases(u.text, { ahead, rtf: this.stats.rtf ?? .5 }), rate = this.rate * (u.rate ?? 1);
    const job = { part: (k, samples, sr, phones, ms) => sink.sound(k, samples, sr, phones, ms), fail: (why) => sink.fail({ code: 'failed', message: why }) };
    const made = parts.map((p) => deviceInput(p.text, { rate, preset: u.preset }));
    sink.plan(made.map((m, k) => ({ phones: timePhones(m.phones, { rate: rate / this.scale }), word: parts[k].word })));
    made.forEach((m) => { m.guess = timePhones(m.phones, { rate }).at(-1)?.t1 ?? 0; });
    made.forEach((m, k) => { const x = { key: ++this.key, job, k, ...m }; this.jobs.set(x.key, x); this.waiting.push(x); });
    u.job = job; this.load(); this.next();
  }
  dropJob(job) { for (const [k, x] of this.jobs) if (x.job === job) this.jobs.delete(k); this.waiting = this.waiting.filter((x) => x.job !== job); }
  drop(u) { if (u.job) this.dropJob(u.job); }
  dispose() { this.worker?.terminate(); this.worker = null; this.state = 'dead'; }
}
