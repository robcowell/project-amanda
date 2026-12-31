// Strand atlas: eight bundles of hair drawn on the CPU at start-up, so no texture is downloaded.
// Pure arithmetic, no canvas and no GPU, so every device and the tests get the same pixels.
//   R strand identity (tint, highlight jitter)   G depth in the bundle, 0 buried .. 1 on top
//   B sideways slope of the strand, .5 = straight  A coverage
export const STRIPS = 8;
const KINDS = [ // strands, width px, spread at root/mid/tip, wander, solid backing, stagger at ends
  { n: 130, w: [1.6, 3.4], sp: [1.0, 1.0, 1.0], wander: .020, back: 1, end: [0, 0] },
  { n: 120, w: [1.6, 3.6], sp: [1.0, 1.0, 1.0], wander: .030, back: 1, end: [0, 0] },
  { n: 120, w: [1.6, 3.2], sp: [.92, .96, .52], wander: .030, back: 0, end: [.05, .10] },
  { n: 96, w: [1.6, 3.2], sp: [.92, .90, .40], wander: .045, back: 0, end: [.06, .14] },
  { n: 62, w: [1.4, 2.9], sp: [.86, .80, .34], wander: .055, back: 0, end: [.08, .18] },
  { n: 44, w: [1.3, 2.7], sp: [.74, .80, .42], wander: .070, back: 0, end: [.10, .26] },
  { n: 17, w: [1.2, 2.2], sp: [.60, .78, .90], wander: .080, back: 0, end: [.14, .40] },
  { n: 12, w: [1.2, 2.1], sp: [.52, .66, .92], wander: .095, back: 0, end: [.25, .60] },
];
export function rng(seed) { // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ss = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };

export function buildAtlas(width = 1024, height = 256, seed = 11) {
  const R = rng(seed), W = width / STRIPS, col = new Float32Array(width * height * 3), al = new Float32Array(width * height);
  for (let s = 0; s < STRIPS; s++) {
    const K = KINDS[s], S = [];
    // a few sub-clumps that each strand leans towards: real locks are clumps of clumps
    const nc = 4 + (R() * 4 | 0), cl = []; for (let i = 0; i < nc; i++) cl.push([(i + .5 + (R() - .5) * .8) / nc * 2 - 1, R() * 6.28, .5 + R()]);
    for (let i = 0; i < K.n; i++) {
      let u = R() * 2 - 1; const c = cl[R() * nc | 0];
      S.push({ u, c, pull: .15 + .55 * R(), z: R(), id: R(), w: (K.w[0] + (K.w[1] - K.w[0]) * R() * R()) * W / 128, p1: R() * 6.28, p2: R() * 6.28, f1: 2 + 3 * R(), f2: 7 + 9 * R(), a: K.wander * (.4 + 1.2 * R()), v0: K.end[0] * R() * R(), v1: 1 - K.end[1] * R() });
    }
    S.sort((a, b) => a.z - b.z);
    for (let y = 0; y < height; y++) {
      const v = (y + .5) / height, off = y * width + s * W;
      for (let x = 0; x < W; x++) { const o = off + x; al[o] = K.back; col[o * 3] = .35; col[o * 3 + 1] = .06; col[o * 3 + 2] = .5; }
      const m = ss(0, .45, v), t = ss(.45, 1, v), sp = (K.sp[0] * (1 - m) + K.sp[1] * m) * (1 - t) + K.sp[2] * t;
      for (const k of S) {
        if (v < k.v0 || v > k.v1) continue;
        const cx = k.c[0] + .10 * Math.sin(k.c[1] + v * 5 * k.c[2]), pl = k.pull * (.35 + .65 * ss(.05, .8, v));
        const at = vv => (k.u * (1 - pl) + cx * pl) * sp + k.a * (Math.sin(k.p1 + vv * k.f1 * 3.1) + .35 * Math.sin(k.p2 + vv * k.f2 * 3.1));
        let c = at(v), dc = (c - (k.last ?? c)) * height; k.last = c;     // slope from the row above
        if (K.back) { c = ((c + 1) / 2 % 1 + 1) % 1 * 2 - 1; } else c *= .96;
        const taper = ss(0, .05, v - k.v0 + .015) * ss(0, .16, k.v1 - v + .01), hw = k.w * .5 * (.35 + .65 * taper), px = (c * .5 + .5) * W;
        const x0 = Math.max(0, Math.floor(px - hw)), x1 = Math.min(W - 1, Math.floor(px + hw));
        for (let x = x0; x <= x1; x++) {
          const cov = clamp(Math.min(x + 1, px + hw) - Math.max(x, px - hw)) * Math.min(1, taper * 1.4 + .15); if (cov <= 0) continue;
          const o = off + x, a = cov + al[o] * (1 - cov), f = cov / a, r = (x + .5 - px) / Math.max(hw, .5); // shade the strand round
          col[o * 3] += (k.id - col[o * 3]) * f; col[o * 3 + 1] += (k.z * (1 - .25 * r * r) - col[o * 3 + 1]) * f; col[o * 3 + 2] += (clamp(.5 + dc * .22) - col[o * 3 + 2]) * f; al[o] = a;
        }
      }
    }
  }
  // spread colour a little into empty texels, then make mips weighted by coverage so no dark fringes appear
  const mips = []; let w = width, h = height, C = col, Al = al;
  for (;;) {
    const d = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) { d[4 * i] = C[3 * i] * 255 + .5; d[4 * i + 1] = clamp(C[3 * i + 1]) * 255 + .5; d[4 * i + 2] = C[3 * i + 2] * 255 + .5; d[4 * i + 3] = Al[i] * 255 + .5; }
    mips.push({ data: d, width: w, height: h });
    if (w === 1 && h === 1) break;
    const nw = Math.max(1, w >> 1), nh = Math.max(1, h >> 1), c2 = new Float32Array(nw * nh * 3), a2 = new Float32Array(nw * nh), sx = w > 1 ? 1 : 0, sy = h > 1 ? 1 : 0;
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
      const o = y * nw + x; let A = 0, W2 = 0, r = 0, g = 0, b = 0;
      for (const i of [y * (1 + sy) * w + x * (1 + sx), y * (1 + sy) * w + x * (1 + sx) + sx, (y * (1 + sy) + sy) * w + x * (1 + sx), (y * (1 + sy) + sy) * w + x * (1 + sx) + sx]) { const a = Al[i], q = a + 1e-3; A += a; W2 += q; r += C[3 * i] * q; g += C[3 * i + 1] * q; b += C[3 * i + 2] * q; }
      a2[o] = A / 4; c2[3 * o] = r / W2; c2[3 * o + 1] = g / W2; c2[3 * o + 2] = b / W2;
    }
    w = nw; h = nh; C = c2; Al = a2;
  }
  return { width, height, mips };
}
