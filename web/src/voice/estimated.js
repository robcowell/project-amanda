// Voices whose sound we never touch: the claude.ai page's own, the browser's, and none at all. Phone times are estimates.
import { phonesFor, timePhones } from '../mouth/index.js';
import { tokensOf } from './phrases.js';

const estimate = (text, rate) => timePhones(phonesFor(text, { accent: 'gb' }), { rate });
const lengthOf = (ph) => ph.length ? ph[ph.length - 1].t1 : 0;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** claude.ai's own voices. We hand over lines and are told how many milliseconds of the line have been heard. */
export class ClaudeVoice {
  constructor({ use = globalThis.claude?.use?.bind(globalThis.claude), voice = 'buttery', rate = .95, clock = () => performance.now(), onState = () => {}, onHush = () => {} } = {}) {
    Object.assign(this, { voice, rate, clock, onState, onHush }); this.kind = 'claude'; this.exact = false; this.group = 'claude'; this.lines = new Map(); this.n = 0; this.scale = 1; this.at = null; this.until = 0; this.state = use ? 'loading' : 'dead';
    if (use) this.found = Promise.resolve().then(() => use('tts')).catch(() => null).then((t) => this.wire(t));
  }
  wire(t) {
    if (this.state === 'dead') return; this.t = t; this.state = t ? 'ready' : 'dead'; this.onState(this); if (!t) return;
    t.onLine(({ id }) => this.begin(id));
    t.onPosition(({ id, ms }) => { this.begin(id); const l = this.lines.get(id); if (l) this.at = { l, ms, when: this.clock(), moving: true }; });
    // Stop or Turn off pressed just after a reading ended reaches us only here.
    t.onState(({ state, reason }) => { if (state === 'idle' && (reason === 'viewer_stopped' || reason === 'not_granted') && !this.lines.size) this.onHush(reason); if (this.at) { const p = this.ms(); this.at = { ...this.at, ms: p, when: this.clock(), moving: state === 'speaking' }; } });
  }
  get usable() { return this.state === 'ready' && this.clock() >= this.until; }
  load() {}
  ms() { const a = this.at; if (!a) return 0; return Math.min(a.ms + (a.moving ? Math.min(this.clock() - a.when, 250) : 0), a.l.len); } // about ten reports a second; never guess further than that
  begin(id) {
    const l = this.lines.get(id); if (!l || l.began) return; l.began = true;
    for (const x of this.lines.values()) if (x !== l && x.began && !x.ended) this.finish(x);
    this.at = { l, ms: 0, when: this.clock(), moving: true }; l.sink.start();
  }
  finish(l, playedMs) {
    if (l.ended) return; l.ended = true; this.lines.delete(l.id); if (this.at?.l === l) this.at = null;
    if (playedMs > 200) this.scale = Math.min(1.6, Math.max(.6, this.scale * (1 + .5 * (playedMs / l.len - 1)))); // learn this voice's pace
    l.sink.end();
  }
  say(u, sink) {
    const raw = estimate(u.text, this.rate), ph = raw.map((p) => ({ ...p, t0: p.t0 * this.scale, t1: p.t1 * this.scale })), l = { id: `amanda-${++this.n}`, sink, len: lengthOf(ph), u };
    this.lines.set(l.id, l); u.line = l; sink.plan([{ phones: ph, word: 0 }]);
    this.t.add([{ id: l.id, text: u.text, voice: this.voice, rate: this.rate, language: 'en' }]).then(({ playedMs } = {}) => { if (!l.began) this.begin(l.id); this.finish(l, playedMs); }, (e) => {
      if (l.ended) return; l.ended = true; this.lines.delete(l.id); const heardMs = this.at?.l === l ? this.ms() : 0; if (this.at?.l === l) this.at = null; const code = e?.code ?? 'upstream_error';
      if (code === 'rate_limited') this.until = this.clock() + (e.retryAfterMs || 60000);
      if (code === 'unavailable') { this.state = 'dead'; this.onState(this); }
      sink.fail({ code: code === 'no_gesture' && e?.retryAfterMs ? 'viewer_stopped' : code, heardMs, reason: e?.reason, message: e?.message });
    });
  }
  position() { return this.at ? { u: this.at.l.u, ms: this.ms() } : null; }
  drop(u) { if (u.line) { u.line.ended = true; this.lines.delete(u.line.id); } }
  async stop() { for (const l of this.lines.values()) l.ended = true; this.lines.clear(); this.at = null; await Promise.race([Promise.resolve(this.t?.stop?.()).catch(() => {}), wait(300)]); }
  dispose() { this.stop(); this.state = 'dead'; }
}

const LIKED = [/serena/i, /kate/i, /stephanie/i, /google uk english female/i, /libby|sonia|maisie/i, /martha/i, /hazel|susan/i];
export function chooseVoice(list) {
  const en = list.filter((v) => /^en/i.test(v.lang)), gb = en.filter((v) => /^en[-_]GB/i.test(v.lang));
  for (const re of LIKED) { const v = gb.find((x) => re.test(x.name)); if (v) return v; }
  return gb.find((v) => !/male\b|daniel|george|arthur|oliver|ryan|thomas/i.test(v.name.replace(/female/i, ''))) ?? gb[0] ?? en.find((v) => /samantha|female|aria|jenny|karen|moira/i.test(v.name)) ?? en[0] ?? null;
}

/** speechSynthesis. Word boundaries keep the mouth in step where the browser reports them. */
export class BrowserVoice {
  constructor({ synth = globalThis.speechSynthesis, Utterance = globalThis.SpeechSynthesisUtterance, rate = .95, clock = () => performance.now() } = {}) {
    Object.assign(this, { synth, Utterance, rate, clock }); this.kind = 'browser'; this.exact = false; this.group = 'browser'; this.state = synth && Utterance ? 'ready' : 'dead'; this.live = new Set(); this.at = null; this.scale = 1;
    try { synth?.getVoices(); } catch { /* fills the list */ }
  }
  get usable() { return this.state === 'ready'; }
  load() {}
  unlock() { if (this.usable && !this.primed) { this.primed = true; try { const x = new this.Utterance(''); x.volume = 0; this.synth.speak(x); } catch { /* fine */ } } }
  say(u, sink) {
    const words = tokensOf(u.text), text = words.join(' '), starts = []; let c = 0; for (const w of words) { starts.push(c); c += w.length + 1; }
    const ph = estimate(u.text, this.rate).map((p) => ({ ...p, t0: p.t0 * this.scale, t1: p.t1 * this.scale })), len = lengthOf(ph), at = words.map((_, i) => ph.find((p) => p.word === i && p.p !== 'SIL')?.t0);
    sink.plan([{ phones: ph, word: 0 }]);
    const x = new this.Utterance(text), v = chooseVoice(this.synth.getVoices() ?? []); if (v) { x.voice = v; x.lang = v.lang; } else x.lang = 'en-GB'; x.rate = this.rate;
    const l = { u, x, len, done: false }; u.line = l; this.live.add(l); // held, or Chrome may collect it and never call back
    const over = (f) => { if (l.done) return; l.done = true; clearTimeout(l.timer); this.live.delete(l); if (this.at?.l === l) this.at = null; f(); };
    x.onstart = () => { if (l.done) return; clearTimeout(l.timer); l.t0 = this.clock(); this.at = { l, ms: 0, when: this.clock(), cap: len }; sink.start(); l.timer = setTimeout(() => over(() => sink.end()), len * 2.5 + 8000); };
    x.onboundary = (e) => {
      if (l.done || (e.name && e.name !== 'word')) return; let i = starts.findIndex((s) => s > e.charIndex); i = (i < 0 ? words.length : i) - 1; if (at[i] === undefined) return;
      const nx = at.slice(i + 1).find((t) => t !== undefined); this.at = { l, ms: at[i], when: this.clock(), cap: nx ?? len };
    };
    x.onend = () => over(() => { const real = this.clock() - l.t0; if (l.t0 && real > 400) this.scale = Math.min(1.8, Math.max(.5, this.scale * (1 + .4 * (real / len - 1)))); if (!l.t0) sink.start(); sink.end(); });
    x.onerror = (e) => over(() => sink.fail({ code: e.error === 'not-allowed' ? 'no_gesture' : 'failed', message: e.error }));
    const first = this.live.size === 1; const watch = () => { l.timer = setTimeout(() => { if (this.synth.speaking && this.live.values().next().value !== l) return watch(); over(() => { this.state = 'dead'; sink.fail({ code: 'failed', message: 'the browser voice never started' }); }); }, 4000); }; watch();
    if (first && this.synth.paused) this.synth.resume(); this.synth.speak(x);
  }
  position() { const a = this.at; return a ? { u: a.l.u, ms: Math.min(a.ms + this.clock() - a.when, a.cap) } : null; }
  drop(u) { if (u.line) { u.line.done = true; clearTimeout(u.line.timer); this.live.delete(u.line); } }
  async stop() { for (const l of this.live) { l.done = true; clearTimeout(l.timer); } this.live.clear(); this.at = null; try { this.synth?.cancel(); } catch { /* gone */ } }
  dispose() { this.stop(); this.state = 'dead'; }
}

/** No sound: only the times, for captions and tests. */
export class SilentVoice {
  constructor({ rate = 1, clock = () => performance.now(), speedup = 1 } = {}) { Object.assign(this, { rate, clock, speedup }); this.kind = 'silent'; this.exact = false; this.group = 'silent'; this.state = 'ready'; this.queue = []; this.at = null; }
  get usable() { return true; }
  load() {}
  say(u, sink) { const ph = estimate(u.text, this.rate), l = { u, sink, len: Math.max(200, lengthOf(ph)) }; u.line = l; sink.plan([{ phones: ph, word: 0 }]); this.queue.push(l); if (!this.at) this.next(); }
  next() { const l = this.queue.shift(); this.at = null; if (!l) return; this.at = { l, when: this.clock() }; this.timer = setTimeout(() => { this.at = null; l.sink.end(); if (!this.at) this.next(); }, l.len / this.speedup); l.sink.start(); }
  position() { const a = this.at; return a ? { u: a.l.u, ms: Math.min((this.clock() - a.when) * this.speedup, a.l.len) } : null; }
  drop(u) { this.queue = this.queue.filter((l) => l !== u.line); }
  async stop() { clearTimeout(this.timer); this.queue = []; this.at = null; }
  dispose() { this.stop(); }
}
