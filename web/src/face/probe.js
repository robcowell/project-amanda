// The few vertices the processor follows too, through the same curves as the picture: lid margins and the lip pair.
import { mapCurves } from './curvemap.js';
export function createProbe(F) {
  const h = F.h, W = new Map();
  const follow = (ids) => ids.map((i) => ({ i, p: [F.pos[i * 3], F.pos[i * 3 + 1], F.pos[i * 3 + 2]], d: F.morphs.map((m) => [m.name, m.d[i * 4], m.d[i * 4 + 1], m.d[i * 4 + 2]]).filter((a) => a[1] || a[2] || a[3]) }));
  const move = (v, w, c) => { let s = v.p[c]; for (const d of v.d) { const x = w.get(d[0]); if (x) s += x * d[c + 1]; } return s; };
  const R = h.eyeR, lids = h.eyes.map(({ c }) => { const U = [], L = [];
    for (let b = 0; b < 9; b++) { const x0 = (-1 + b / 4) * .80, u = [], l = [];                 // every vertex of the margin near this column
      for (let i = 0; i < h.parts.face; i++) { const x = (F.pos[i * 3] - c[0]) / R, y = (F.pos[i * 3 + 1] - c[1]) / R, z = (F.pos[i * 3 + 2] - c[2]) / R, r = Math.hypot(x, y, z);
        if (z < .3 || r > 1.075 || r < .985 || Math.abs(x - x0) > .06) continue; (y > -.02 - .05 * x * x ? u : l).push(i); }
      U.push(u); L.push(l); }
    const fill = (a) => a.map((v, i) => follow(v.length ? v : a[a.reduce((b, w, j) => w.length && (b < 0 || Math.abs(j - i) < Math.abs(b - i)) ? j : b, -1)]));
    return { c, U: fill(U), L: fill(L) }; });
  const up = follow(h.lipUp), lo = follow(h.lipLo);
  const cols = (h.mouU || []).map((u, i) => [follow(u), follow(h.mouL[i])]), row = cols.map(() => [0, 0, 0]);
  const sine = (v, w, c) => { const x = move(v, w, 0) - c[0], y = move(v, w, 1) - c[1], z = move(v, w, 2) - c[2]; return y / Math.hypot(x, y, z); };
  return { W,
    /** the slit of the mouth: height of the upper and of the lower lip at nine places from x -2.8 to 2.8, closed beyond the corners. Returns the half width */
    mouthLines(w, U, L) { cols.forEach(([u, l], i) => { const r = row[i]; let a = 99, b = -99, x = 0; for (const v of u) { a = Math.min(a, move(v, w, 1)); x += move(v, w, 0) / u.length; } for (const v of l) b = Math.max(b, move(v, w, 1)); r[0] = x; r[1] = a; r[2] = b; }); const n = row.length; if (!n) return 0;
      for (let k = 0; k < 9; k++) { const x = -3.2 + k * .8; let i = 0; while (i < n - 2 && row[i + 1][0] < x) i++; const p = row[i], q = row[i + 1], t = (x - p[0]) / Math.max(q[0] - p[0], .01), c = Math.max(0, Math.min(1, t)), out = Math.abs(t - c); U[k] = p[1] + (q[1] - p[1]) * c; L[k] = p[2] + (q[2] - p[2]) * c; if (out > 0) { const m = (U[k] + L[k]) / 2; U[k] = L[k] = m; } }
      return Math.max(Math.abs(row[0][0]), Math.abs(row[n - 1][0])); },
    /** lid margins of one eye as sines of the angle above its centre, 9 samples across */
    lidLines(e, w, U, L) { const l = lids[e]; for (let k = 0; k < 9; k++) { U[k] = 9; for (const v of l.U[k]) U[k] = Math.min(U[k], sine(v, w, l.c)); L[k] = -9; for (const v of l.L[k]) L[k] = Math.max(L[k], sine(v, w, l.c)); } },
    /** cm between the inner lips at the middle of the mouth; zero or less is closed */
    lipGap(curves) { mapCurves(curves, 0, 0, W, h); let u = 99, l = -99; for (const v of up) u = Math.min(u, move(v, W, 1)); for (const v of lo) l = Math.max(l, move(v, W, 1)); return u - l; } };
}
