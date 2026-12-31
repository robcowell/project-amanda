// One WebAudio queue for every voice that gives us samples. It knows what is being HEARD, which on a phone with
// Bluetooth headphones can be a quarter of a second behind what has been handed over.

export class Player {
  constructor({ Ctx = globalThis.AudioContext ?? globalThis.webkitAudioContext, sessionType = 'playback', now = () => performance.now() } = {}) {
    this.Ctx = Ctx; this.sessionType = sessionType; this.clock = now; this.ctx = null; this.segs = []; this.next = 0; this.heard = 0; this.timer = 0;
  }

  /** Call inside a tap. Safe to call again and again. */
  unlock() {
    if (!this.Ctx) return false;
    try {
      const s = globalThis.navigator?.audioSession; // iPhone: be heard with the ring switch off, but leave another part's choice alone
      if (s && this.sessionType && s.type === 'auto') s.type = this.sessionType;
    } catch { /* not allowed here */ }
    if (!this.ctx) {
      this.ctx = new this.Ctx({ latencyHint: 'interactive' });
      this.out = this.ctx.createGain(); this.out.connect(this.ctx.destination);
      const b = this.ctx.createBuffer(1, 1, 24000), n = this.ctx.createBufferSource(); n.buffer = b; n.connect(this.out); n.start(0);
    }
    if (this.ctx.state !== 'running' && this.ctx.state !== 'closed') this.ctx.resume?.()?.catch?.(() => {});
    return true;
  }

  get busy() { return this.segs.length > 0; }
  get running() { return this.ctx?.state === 'running'; }

  /** Context time, in seconds, of the sound reaching the ear now. Never goes backwards. */
  audible() {
    const c = this.ctx; if (!c) return 0;
    const late = c.outputLatency || c.baseLatency || 0; let t = c.currentTime - late;
    try { // smoother than currentTime, which moves in steps; trusted only when it agrees
      const s = c.getOutputTimestamp?.();
      if (s && s.contextTime > 0 && s.performanceTime > 0) { const e = s.contextTime + (this.clock() - s.performanceTime) / 1000; if (e <= c.currentTime + .02 && Math.abs(e - t) < .25) t = e; }
    } catch { /* old Safari */ }
    return this.heard = Math.max(this.heard, t);
  }

  /** samples: Float32Array mono. seg gets { at, seconds } and its onStart/onEnd are called when it is heard. */
  add(samples, rate, seg) {
    this.unlock(); const c = this.ctx, b = c.createBuffer(1, samples.length, rate); b.getChannelData(0).set(samples);
    const n = c.createBufferSource(), g = c.createGain(); n.buffer = b; n.connect(g); g.connect(this.out);
    seg.at = Math.max(this.next, c.currentTime + .02); seg.seconds = b.duration; seg.node = n; seg.gain = g; n.start(seg.at); this.next = seg.at + b.duration;
    this.segs.push(seg); if (!this.timer) this.timer = setInterval(() => this.tick(), 10);
    return seg;
  }

  tick() {
    const t = this.audible();
    while (this.segs.length) {
      const s = this.segs[0];
      if (!s.started && t >= s.at) { s.started = true; s.onStart?.(); }
      if (this.segs[0] !== s) continue;           // a listener stopped everything
      if (s.started && t >= s.at + s.seconds) { this.segs.shift(); s.node.disconnect(); s.onEnd?.(); } else break;
    }
    if (!this.segs.length) { clearInterval(this.timer); this.timer = 0; }
  }

  /** Seconds of sound handed over and not yet played. */
  ahead() { return this.segs.length ? Math.max(0, this.next - this.ctx.currentTime) : 0; }

  /** { seg, ms } of what is heard now, or null. */
  position() { const s = this.segs[0]; if (!s?.at) return null; const t = this.audible(); return t < s.at ? null : { seg: s, ms: Math.min(t - s.at, s.seconds) * 1000 }; }

  /** Fades what is sounding and drops the rest. Returns once it is silent. */
  async stop(fadeMs = 80) {
    const segs = this.segs; this.segs = []; clearInterval(this.timer); this.timer = 0; this.next = 0;
    if (!segs.length) return;
    const t = this.ctx.currentTime, end = t + fadeMs / 1000;
    for (const s of segs) {
      const p = s.gain.gain;
      if (s.at > end) { s.node.stop(0); continue; }
      p.setValueAtTime(1, t); p.linearRampToValueAtTime(0, end); s.node.stop(end + .01);
    }
    await new Promise((r) => setTimeout(r, fadeMs));
    setTimeout(() => { for (const s of segs) s.gain.disconnect(); }, 60);
  }

  dispose() { clearInterval(this.timer); this.ctx?.close?.()?.catch?.(() => {}); this.ctx = null; this.segs = []; }
}
