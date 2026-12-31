"""Brow and lash hairs as short curves. Every point is glued to a cage triangle: 3 indices, 2 weights, lift along the normal."""
import numpy as np, ict, rig, shape
import trimesh
from scipy.interpolate import CubicSpline
ss = shape.ss
def browpath(L, sg, ids):
    """five points from the nose outwards: low, nearly straight, a soft peak at two thirds"""
    K = L[ids].copy(); K[0] += [sg * .20, -.20, 0]; K[1] += [0, -.26, 0]; K[2] += [0, -.24, 0]; K[3] += [sg * .05, -.06, 0]; K[4] += [sg * -.02, .34, 0]
    return K
def make():
    P, M = rig.build(); rng = np.random.default_rng(11); D = rig.D; L = P[D['lm']]; out = []; meta = []
    fq = ict.tris(rig.q[slice(*ict.P['face'])]); tm = trimesh.Trimesh(P[:9409], fq, process=False); n = ict.vnormals(P[:9409], fq)
    def glue(X, lift):
        c, d, ti = tm.nearest.on_surface(X); b = trimesh.triangles.points_to_barycentric(P[fq[ti]], c); return fq[ti], b, lift, c
    # --- brows. A path for each side, hairs leave it at angles that turn from upright to swept
    for sg, ids in ((1, [22, 23, 24, 25, 26]), (-1, [21, 20, 19, 18, 17])):
        K = browpath(L, sg, ids)
        s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(K, axis=0), axis=1))]; s /= s[-1]; cs = CubicSpline(s, K)
        N = 760; t = rng.beta(1.05, 1.2, N) * 1.0; p = cs(t); half = .37 * ss(-.18, .22, t) * (1 - .70 * ss(.45, 1.02, t))
        o = np.clip(rng.normal(0, .60, N), -1.2, 1.2); root = p.copy(); root[:, 1] += o * half; tang = cs(t, 1); tang /= np.linalg.norm(tang, axis=1)[:, None]
        ln = (.78 * (1 - .45 * ss(.55, 1, t)) * (.75 + .25 * ss(0, .15, t))) * (.6 + .5 * rng.random(N))
        lean = np.radians(np.interp(t, [0, .10, .25, .5, 1], [68, 52, 30, 14, 4]) - o * np.interp(t, [0, .3, 1], [6, 20, 16]) + rng.normal(0, 7, N))
        bend = np.radians(np.interp(t, [0, .3, 1], [22, 20, 10]) + rng.normal(0, 8, N)); up = np.cross([0, 0, 1.], tang) * sg
        up = np.stack([-tang[:, 1], tang[:, 0], np.zeros(N)], 1); up *= np.sign(up[:, 1])[:, None]; up /= np.linalg.norm(up, axis=1)[:, None]
        X = root.copy(); pts = [glue(X, np.full(N, -.004))]
        for j in range(1, 5):
            a = lean - bend * (j / 4); d = np.cos(a)[:, None] * tang + np.sin(a)[:, None] * up; X = pts[-1][3] + d * (ln / 4)[:, None]
            pts.append(glue(X, np.full(N, [0, .035, .055, .062, .055][j]) * (.7 + .6 * rng.random(N))))
        for i in range(N): out.append([(a[0][i], a[1][i], a[2][i]) for a in pts]); meta.append((0, rng.random(), float(np.interp(t[i], [0, .12, .8, 1], [.62, .95, .80, .35]))))
    # --- lashes on ICT's lash strips
    for k in ('lashL', 'lashR'):
        a, b = ict.P[k]; tq = rig.D['q'][a:b]; tu = rig.D['qt'][a:b]; f = ict.tris(tq); fu = ict.tris(tu); UV = rig.D['vt'][fu]    # tri uvs
        uv = UV.reshape(-1, 2); sheet = np.floor((1 - UV.mean(1)[:, 1]) * 6).clip(0, 5).astype(int); u0, u1 = uv[:, 0].min(), uv[:, 0].max()
        def find(sh, u, r):                       # u 0..1 along the lid, r 0 root .. 1 tip
            m = np.where(sheet == sh)[0]; T = UV[m]; v = 1 - T[..., 1]; lo, hi = v.min(), v.max(); q = np.array([u0 + (u1 - u0) * np.clip(u, .004, .996), 1 - (lo + (hi - lo) * np.clip(r, .004, .996))])
            A, B, C = T[:, 0], T[:, 1], T[:, 2]; den = (B[:, 1] - C[:, 1]) * (A[:, 0] - C[:, 0]) + (C[:, 0] - B[:, 0]) * (A[:, 1] - C[:, 1]); den = np.where(np.abs(den) < 1e-12, 1e-12, den)
            w0 = ((B[:, 1] - C[:, 1]) * (q[0] - C[:, 0]) + (C[:, 0] - B[:, 0]) * (q[1] - C[:, 1])) / den; w1 = ((C[:, 1] - A[:, 1]) * (q[0] - C[:, 0]) + (A[:, 0] - C[:, 0]) * (q[1] - C[:, 1])) / den; w2 = 1 - w0 - w1
            j = np.argmax(np.minimum(np.minimum(w0, w1), w2)); W = np.clip([w0[j], w1[j], w2[j]], 0, 1); return f[m[j]], W / W.sum()
        for shs, N, lmin, lmax, cl in (((0, 1, 2), 150, .55, 1.0, 26), ((3, 4, 5), 74, .35, .62, 16)):
            for i in range(N):
                u = (i + rng.random()) / N; edge = ss(0, .10, u) * ss(1, .93, u); ln = (lmin + (lmax - lmin) * rng.random() ** .7) * (.45 + .55 * edge); sh = shs[rng.integers(0, 3)]
                uc = (np.floor(u * cl) + .5 + rng.normal(0, .15)) / cl; pull = .55 * rng.random(); cur = rng.normal(0, .012); pt = []
                for j in range(5):
                    r = j / 4 * ln; uu = u + (uc - u) * pull * (j / 4) ** 1.2 + cur * (j / 4) ** 2; T, W = find(sh, uu, r); pt.append((T, W, 0.))
                out.append(pt); meta.append((1 if shs[0] == 0 else 2, rng.random(), .55 + .45 * edge))
    return out, np.array(meta)
if __name__ == '__main__':
    o, m = make(); print(len(o), np.bincount(m[:, 0].astype(int)))
