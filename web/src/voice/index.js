// Her voice. See DESIGN.md. Several voices behind one queue: the first that can speak a line speaks it, and position()
// always answers "what is being heard now".
import { buildTrack, joinTracks } from '../mouth/index.js';
import { Player } from './player.js';
import { DeviceVoice } from './device.js';
import { GreetingVoice } from './greeting.js';
import { ClaudeVoice, BrowserVoice, SilentVoice } from './estimated.js';
import { tokensOf, wordTimes, heardUpTo } from './phrases.js';

const REFUSED = new Set(['not_granted']);                                   // the person said no: never speak another way
const HUSH = new Set(['viewer_stopped']);                                   // they pressed Stop: quiet until they tap or type again
const LET_GO = new Set(['stopped', 'interrupted', 'hidden', 'replaced', 'time_limit']); // over, and not to be said again
const SILENT_ONCE = new Set(['busy']);                                      // their microphone is open: do not talk over it

/**
 * prefer: 'device' | 'claude' | 'browser' | 'silent', best first. Prepared greetings are always used when a line matches.
 * patienceMs: how long a line waits for the device voice to arrive before the next voice speaks it.
 * preload: true fetches the device voice at once; otherwise after her first word, or when preload() is called.
 * onProgress(0..1): the greetings only, so the page is ready early; the device voice reports through on('progress').
 */
export async function createVoice(opts = {}) {
  const v = new Voice(opts); await v.open(); return v;
}

class Voice {
  constructor({ prefer = ['device', 'claude', 'browser', 'silent'], assetBase = 'assets/', onProgress = () => {}, patienceMs = 8000, preload = false, rate = 1, claudeVoice = 'buttery', greetings = true, audioSession = 'playback', providers = {}, player } = {}) {
    const base = assetBase.replace(/\/?$/, '/') + 'voice/';
    this.player = player ?? new Player({ sessionType: audioSession }); this.onProgress = onProgress; this.patience = patienceMs; this.early = preload;
    this.listeners = { start: [], end: [], kind: [], progress: [], error: [] }; this.queue = []; this.live = []; this.run = []; this.muted = false; this.refused = false; this.auto = 0; this.tail = null;
    const changed = () => { this.told(); this.pump(); };
    const make = {
      device: () => new DeviceVoice({ base, player: this.player, rate, onProgress: (f) => this.fire('progress', { voice: 'device', fraction: f }), onState: (d) => { if (d.state === 'dead') this.fire('error', { voice: 'device', message: d.stats.why }); changed(); } }),
      claude: () => new ClaudeVoice({ voice: claudeVoice, rate: .95 * rate, onState: changed }), browser: () => new BrowserVoice({ rate: .95 * rate }), silent: () => new SilentVoice({ rate }),
    };
    this.voices = [...new Set([...prefer, 'silent'])].map((k) => providers[k] ?? make[k]?.()).filter(Boolean);
    this.hello = greetings && prefer.some((k) => k !== 'silent') ? providers.greeting ?? new GreetingVoice({ base, player: this.player }) : null;
    for (const p of this.voices) if (p.kind === 'claude') p.onHush = (why) => { if (REFUSED.has(why)) this.refuse(); else this.hush(); this.told(); };
    this.silent = this.voices.find((p) => p.kind === 'silent'); this.last = null;
  }

  async open() {
    this.onTouch = () => { if (this.muted && performance.now() > this.quietUntil) this.muted = false; };
    for (const e of ['pointerdown', 'keydown']) globalThis.addEventListener?.(e, this.onTouch, { capture: true, passive: true });
    if (this.hello) await Promise.race([this.hello.load(), new Promise((r) => setTimeout(r, 6000))]);
    if (this.early) this.preload(); this.last = this.kind; this.onProgress(1);
  }

  /** Greetings she can say at once: [{ text }]. A different first one each visit. */
  get greetings() { return this.hello?.usable ? this.hello.lines.map((l) => ({ id: l.id, text: l.text })) : []; }
  get best() { return this.muted || this.refused ? this.silent : this.voices.find((p) => p.usable || p.state === 'loading') ?? this.silent; }
  get kind() { return this.best.kind; }
  get exact() { return this.best.exact; }
  get status() { return { kind: this.kind, refused: this.refused, muted: this.muted, voices: this.voices.map((p) => ({ kind: p.kind, state: p.state, ...p.stats })) }; }
  /** 1 is her normal pace; takes effect from the next thing she says. The recorded greeting keeps its own. */
  get pace() { return this.rate ?? 1; }
  set pace(r) { const k = r / this.pace; this.rate = r; for (const p of this.voices) if (p.rate) p.rate *= k; }
  get speaking() { return this.live.length + this.queue.length > 0; }

  on(name, f) { (this.listeners[name] ??= []).push(f); return () => { this.listeners[name] = this.listeners[name].filter((x) => x !== f); }; }
  fire(name, data) { for (const f of this.listeners[name] ?? []) try { f(data); } catch (e) { console.error(e); } }
  told() { const k = this.kind; if (k !== this.last) { this.last = k; this.fire('kind', { kind: k, exact: this.exact }); } }

  /** Call inside the first tap, before any waiting. say() does it too, so a say() straight from the tap is enough. */
  unlock() { if (this.refused) return; this.player.unlock(); for (const p of this.voices) if (p.usable) p.unlock?.(); }
  preload() { if (!this.refused) this.voices.find((p) => p.kind === 'device' && p.usable)?.load(); }

  say({ id = `v${++this.auto}`, text, preset, rate } = {}) {
    if (!this.refused && !this.muted) this.unlock();
    if (!this.speaking) this.run = [];
    const u = { id, text: String(text ?? '').trim(), preset, rate, tried: new Set(), since: performance.now(), words: tokensOf(text ?? ''), started: false, ended: false };
    u.done = new Promise((r) => { u.resolve = r; });
    this.queue.push(u); this.run.push(u); this.pump();
    return { id, done: u.done };
  }

  choose(u) {
    if (this.refused || this.muted || u.quiet) return this.silent;
    if (this.hello?.usable && !u.tried.has(this.hello) && this.hello.has(u.text)) return this.hello;
    for (const p of this.voices) {
      if (u.tried.has(p)) continue;
      if (p.kind === 'device' && p.usable && p.state !== 'ready') { // still arriving: wait a while, but let one answer keep one voice
        p.load(); const left = this.patience - (performance.now() - u.since);
        if (left > 0 && !this.stoodIn) { clearTimeout(this.waiter); this.waiter = setTimeout(() => this.pump(), left + 5); return null; }
        continue;
      }
      if (p.kind === 'claude' && p.state === 'loading' && performance.now() - u.since < 1500) { clearTimeout(this.waiter); this.waiter = setTimeout(() => this.pump(), 1505); return null; }
      if (p.usable) { if (p !== this.voices[0]) this.stoodIn = true; return p; }
    }
    return this.silent;
  }

  pump() {
    while (this.queue.length) {
      const u = this.queue[0]; if (!u.text) { this.queue.shift(); this.live.push(u); this.begin(u); this.finish(u); continue; }
      const p = this.choose(u); if (!p) return;
      if (this.live.some((x) => x.by.group !== p.group)) return; // another voice is still talking
      this.queue.shift(); this.live.push(u); u.by = p; this.hand(u, p);
    }
    if (!this.live.length) this.stoodIn = false;
  }

  hand(u, p) {
    let failed = false; const mine = () => u.by === p && !u.ended && !failed && this.live.includes(u);
    const sink = {
      plan: (parts) => { u.parts = parts.map((x) => ({ word: x.word, phones: x.phones, ms: x.phones.at(-1)?.t1 ?? 0, exact: false })); this.lay(u); },
      sound: (k, samples, rate, phones, ms) => {
        if (!mine()) return; const part = u.parts[k]; Object.assign(part, { phones, ms, exact: true, track: null, energy: envelope(samples, rate) }); this.lay(u);
        part.seg = { u, part, onStart: () => { if (k === 0) this.begin(u); }, onEnd: () => { if (k === u.parts.length - 1) this.finish(u); } };
        this.player.add(samples, rate, part.seg);
      },
      start: () => mine() && this.begin(u), end: () => mine() && this.finish(u), fail: (e) => { if (mine()) { failed = true; this.failed(u, p, e ?? {}); } },
    };
    try { p.say(u, sink); } catch (e) { sink.fail({ code: 'failed', message: String(e?.message ?? e) }); }
  }

  hush() { this.muted = true; this.quietUntil = performance.now() + 6000; }
  refuse() { this.refused = true; for (const x of this.voices) if (x.kind !== 'silent') x.dispose(); }

  failed(u, p, { code = 'failed', reason, message, heardMs = 0 }) {
    if (u.started) u.heard = heardUpTo(u.text, u.times, heardMs || this.reached(u)); // cut off part-way
    this.fire('error', { voice: p.kind, id: u.id, code, reason, message });
    const again = () => { this.live = this.live.filter((x) => x !== u); this.queue.unshift(u); this.told(); };
    if (REFUSED.has(code)) { this.refuse(); u.tried.add(p); if (u.started) this.finish(u); else again(); this.pump(); return; }
    if (HUSH.has(reason) || HUSH.has(code)) { this.hush(); this.told(); return this.finish(u, u.started); }
    if (LET_GO.has(reason) || LET_GO.has(code) || u.started) return this.finish(u, u.started); // half said is not said twice
    if (SILENT_ONCE.has(code)) u.quiet = true; else u.tried.add(p);
    again(); this.pump();
  }

  /** Lays the pieces end to end on the utterance's own clock and refreshes what the page can read. */
  lay(u) {
    let at = 0; const all = []; for (const x of u.parts) { x.at = at; at += x.ms; for (const p of x.phones) all.push({ ...p, word: p.word + x.word, t0: p.t0 + x.at, t1: p.t1 + x.at }); }
    u.durationMs = at; u.phones = all; u.times = wordTimes(u.words.length, all);
    u.joined = null; // made again, when next asked for, from the corrected times
    const whole = () => (u.joined ??= joinTracks(u.parts.map((x) => ({ at: x.at, track: (x.track ??= buildTrack(x.phones, { durationMs: x.ms, energy: x.energy, seed: u.id.length + x.word })) }))));
    u.track ??= {
      sample: (ms, out) => whole().sample(ms, out), closure: (ms) => whole().closure(ms), accent: (ms) => whole().accent(ms), get accents() { return whole().accents; },
      get durationMs() { return u.durationMs; }, get tailMs() { return whole().tailMs; }, get words() { return u.times; }, get phones() { return u.phones; }, get exact() { return u.parts.every((x) => x.exact); },
    };
  }

  begin(u) { if (u.started) return; u.started = true; this.fire('start', { id: u.id, text: u.text, track: u.track, durationMs: u.durationMs ?? 0, kind: u.by?.kind }); if (u.by?.kind !== 'silent') this.preload(); }
  /** spoken = false: it never made a sound, so there is an 'end' without a 'start' and nothing of it was heard. */
  finish(u, spoken = true) {
    if (u.ended) return; if (!u.started && spoken) this.begin(u); if (u.ended) return; u.heard ??= spoken ? u.text : ''; u.ended = true; this.live = this.live.filter((x) => x !== u); this.tail = u.started && u.track ? { u, ms: u.heard === u.text ? u.durationMs : this.reached(u), when: performance.now() } : null;
    this.fire('end', { id: u.id, text: u.text, heard: u.heard, complete: u.heard === u.text, track: u.track, durationMs: u.durationMs ?? 0, kind: u.by?.kind }); u.resolve({ spoken, heard: u.heard }); this.pump(); if (!this.speaking) this.stoodIn = false;
  }

  /** How far into the line the finished pieces go. */
  reached(u) { const p = this.player.position(); if (p?.seg.u === u) return p.seg.part.at + p.ms; let ms = 0; for (const x of u.parts ?? []) if (x.seg?.started) ms = x.at + x.ms; return ms; }

  /** { id, ms } of what is heard now, or null. After the last sound it runs on for the track's tailMs, so the lips settle. */
  position() {
    const u = this.live[0], t = this.tail;
    if (!u?.started) { if (!t) return null; const over = performance.now() - t.when; if (over <= t.u.track.tailMs) return { id: t.u.id, ms: t.ms + over }; this.tail = null; return null; }
    if (u.by?.group === 'samples') {
      const p = this.player.position(); if (p?.seg.u === u) return { id: u.id, ms: p.seg.part.at + p.ms };
      return { id: u.id, ms: this.reached(u) }; // a gap while the next piece is made
    }
    const p = u.by?.position(); return p && p.u === u ? { id: u.id, ms: p.ms } : null;
  }

  /** heardText: every word that reached the ear since she last began to speak. heard: the same, line by line. */
  async stop({ fadeMs = 80 } = {}) {
    clearTimeout(this.waiter); const at = this.live[0]?.started ? this.position() : null, run = this.run, live = this.live, queued = this.queue;
    this.queue = []; this.live = []; this.run = []; this.stoodIn = false; this.tail = null;
    const heard = run.map((u) => ({ id: u.id, complete: u.ended && u.heard === u.text, text: u.ended ? u.heard : u.started && at?.id === u.id ? heardUpTo(u.text, u.times, at.ms) : '' })).filter((x) => x.text);
    const used = new Set(live.map((u) => u.by)); for (const u of live) { u.ended = true; u.by?.drop?.(u); u.resolve({ spoken: false }); } for (const u of queued) { u.ended = true; u.resolve({ spoken: false }); }
    await Promise.all([this.player.stop(fadeMs), ...[...used].map((p) => p?.stop?.())]);
    return { heardText: heard.map((x) => x.text).join(' '), heard };
  }

  dispose() { this.stop({ fadeMs: 0 }); for (const p of [...this.voices, this.hello]) p?.dispose?.(); this.player.dispose(); for (const e of ['pointerdown', 'keydown']) globalThis.removeEventListener?.(e, this.onTouch, { capture: true }); }
}

/** Loudness every 20 ms, 0..1, so a word she leans on opens the mouth a little more. */
export function envelope(x, sr, stepMs = 20) {
  const w = Math.round(sr * stepMs / 1000), values = new Float32Array(Math.ceil(x.length / w)); let top = .02;
  for (let i = 0; i < values.length; i++) { let s = 0, e = Math.min(x.length, (i + 1) * w); for (let k = i * w; k < e; k++) s += x[k] * x[k]; values[i] = Math.sqrt(s / w); if (values[i] > top) top = values[i]; }
  for (let i = 0; i < values.length; i++) values[i] /= top; return { stepMs, values };
}
