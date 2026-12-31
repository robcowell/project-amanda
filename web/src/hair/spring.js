// Secondary motion: the loose ends follow the head a moment late, then settle. Plain numbers, no three.
// Quaternions are [x, y, z, w]. `lag` is a rotation vector and `lean` a direction change, both in head space.
const mul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const conj = q => [-q[0], -q[1], -q[2], q[3]];
const rot = (q, v) => { const r = mul(mul(q, [v[0], v[1], v[2], 0]), conj(q)); return [r[0], r[1], r[2]]; };
const log = q => { const s = q[3] < 0 ? -1 : 1, l = Math.hypot(q[0], q[1], q[2]), a = 2 * Math.atan2(l, q[3] * s), k = l > 1e-8 ? a / l * s : 2 * s; return [q[0] * k, q[1] * k, q[2] * k]; };
const exp = v => { const a = Math.hypot(...v), k = a > 1e-8 ? Math.sin(a / 2) / a : .5; return [v[0] * k, v[1] * k, v[2] * k, Math.cos(a / 2)]; };
export class HairSpring {
  constructor({ hz = 1.45, damping = .30, maxLag = .22, maxLean = .30 } = {}) { Object.assign(this, { hz, damping, maxLag, maxLean }); this.reset(); }
  reset() { this.follow = null; this.vel = [0, 0, 0]; this.lag = [0, 0, 0]; this.lean = [0, 0, 0]; this.last = null; }
  update(now, head) {
    if (!this.follow || this.last === null || now - this.last > .5 || now < this.last) { // first frame, hidden tab, clock reset
      this.follow = [...head]; this.vel = [0, 0, 0]; this.lag = [0, 0, 0];
    } else {
      let dt = now - this.last; const w = 2 * Math.PI * this.hz;
      while (dt > 1e-6) { // small fixed steps keep it stable at any frame rate
        const h = Math.min(dt, 1 / 120); dt -= h;
        const e = log(mul(head, conj(this.follow)));
        for (let k = 0; k < 3; k++) this.vel[k] += (w * w * e[k] - 2 * this.damping * w * this.vel[k]) * h;
        this.follow = mul(exp(this.vel.map(x => x * h)), this.follow); const l = Math.hypot(...this.follow); this.follow = this.follow.map(x => x / l);
      }
      const L = log(mul(conj(head), this.follow)), m = Math.hypot(...L), c = m > this.maxLag ? this.maxLag / m : 1; this.lag = L.map(x => x * c);
      if (m > this.maxLag * 2) this.follow = mul(head, exp(this.lag)); // never trail further than this
    }
    const g = rot(conj(head), [0, -1, 0]), d = [g[0], g[1] + 1, g[2]], m = Math.hypot(...d), c = m > this.maxLean ? this.maxLean / m : 1; this.lean = d.map(x => x * c);
    this.last = now; return this;
  }
}
