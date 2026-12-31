"""Light transfer per cage vertex: 16 SH coefficients per colour, with self shadowing, one hair cap, bounces and scattering.
Also a grey log-occlusion change for the curves that fold or open skin."""
import numpy as np, ict, rig, shape, os, sys
from embreex import rtcore_scene as rs; from embreex.mesh_construction import TriangleMesh
from scipy.spatial import cKDTree
import hairdata
PARTS = ('face', 'head', 'socketM', 'socketEL', 'socketER', 'gums', 'teeth')
Q = np.concatenate([rig.q[slice(*ict.P[k])] for k in PARTS]); T = ict.tris(Q); NV = 21451
def sph(d):
    x, y, z = d[..., 0], d[..., 1], d[..., 2]
    return np.stack([np.full_like(x, .282095), .488603 * y, .488603 * z, .488603 * x, 1.092548 * x * y, 1.092548 * y * z, .315392 * (3 * z * z - 1), 1.092548 * x * z, .546274 * (x * x - y * y),
        .590044 * y * (3 * x * x - y * y), 2.890611 * x * y * z, .457046 * y * (5 * z * z - 1), .373176 * z * (5 * z * z - 3), .457046 * x * (5 * z * z - 1), 1.445306 * z * (x * x - y * y), .590044 * x * (x * x - 3 * y * y)], -1)
def ball(c, r, n=24):
    th = np.linspace(0, np.pi, n); ph = np.linspace(0, 2 * np.pi, 2 * n); A, B = np.meshgrid(th, ph, indexing='ij'); v = np.stack([np.sin(A) * np.cos(B), np.cos(A), np.sin(A) * np.sin(B)], -1).reshape(-1, 3) * r + c
    i = np.arange((n - 1) * (2 * n - 1)); a = i // (2 * n - 1) * 2 * n + i % (2 * n - 1); return v, np.concatenate([np.c_[a, a + 1, a + 2 * n], np.c_[a + 1, a + 2 * n + 1, a + 2 * n]])
def push(P, eps=.012):
    X = P.copy()
    for c, r in rig.EYES:
        d = X[:14062] - c; l = np.linalg.norm(d, axis=1); m = (l < rig.ER + eps) & (d[:, 2] > -.2); X[:14062][m] = c + d[m] / l[m][:, None] * (rig.ER + eps)
    return X
nh = ict.V['head'][1]; SD = hairdata.vert_sd(rig.build()[0][:nh])
earv = hairdata.earv; SD[earv] = -1
def hairtris(P, n):
    H = P[:nh] + n[:nh] * (shape.ss(.6, 3.0, SD) * 1.5)[:, None]; t = T[(T < nh).all(1)]; return H, t[(SD[t] > .8).all(1)]
def scene(P, n):
    s = rs.EmbreeScene(); V = [P[:NV]]; F = [T]; H, ht = hairtris(P, n); V.append(H); F.append(ht + NV); o = NV + len(H)
    for c, r in rig.EYES: v, f = ball(c, rig.ER); V.append(v); F.append(f + o); o += len(v)
    V = np.concatenate(V); F = np.concatenate(F); TriangleMesh(s, V[F].astype('f4')); return s, V, F
def bake(P, rays=512, bounces=2, coefs=True, seed=0, sel=None):
    X = push(P)[:NV]; n = ict.vnormals(X, T); s, V, F = scene(X, n); rng = np.random.default_rng(seed)
    K = 16 if coefs else 1; acc = np.zeros((NV, K)); hits = []
    N = NV; idx = np.arange(N) if sel is None else sel
    alb = np.full(len(V), .42); alb[NV:NV + nh] = .05; alb[NV + nh:] = .55; alb[11248:13294] = .22
    H = []; B = 32
    for b in range(0, rays, B):
        u1 = (np.arange(b, b + B) + rng.random((len(idx), B))) / rays; u2 = rng.random((len(idx), B)); r = np.sqrt(u1); a = 2 * np.pi * u2
        z = np.sqrt(1 - u1); w = n[idx]; up = np.where(np.abs(w[:, :1]) > .9, [[0, 1., 0]], [[1., 0, 0]]); t = np.cross(up, w); t /= np.linalg.norm(t, axis=1)[:, None]; bt = np.cross(w, t)
        d = (r * np.cos(a))[..., None] * t[:, None] + (r * np.sin(a))[..., None] * bt[:, None] + z[..., None] * w[:, None]
        o = X[idx] + w * .02; O = np.repeat(o, B, 0); dd = d.reshape(-1, 3); h = s.run(O.astype('f4'), dd.astype('f4')).reshape(len(idx), B)
        if coefs: np.add.at(acc, idx, (sph(d) * (h < 0)[..., None]).sum(1))
        else: np.add.at(acc, idx, ((h < 0) * (d @ LD).clip(.05)).sum(1)[:, None])
        H.append(h)
    acc /= rays; H = np.concatenate(H, 1); out = acc.copy(); fv = F[:, 0]; own = np.where(np.arange(len(V)) < NV, np.arange(len(V)), 0)
    ref = np.where(np.arange(len(V)) < NV + nh, np.arange(len(V)) % NV, 0); ref[NV:NV + nh] = np.arange(nh)
    for _ in range(bounces):
        L = np.zeros((len(idx), K)); 
        for j in range(0, rays, 32):
            h = H[:, j:j + 32]; m = h >= 0; v = F[np.maximum(h, 0), 1]; L += (out[ref[v]] * (alb[v] * m)[..., None]).sum(1)
        new = acc.copy(); new[idx] += L / rays; out = new
    return out, X, n
LD = np.array([-.25, .4, .9]); LD /= np.linalg.norm(LD)
def scatter(A, X, n, part, sig):
    """area weighted diffusion between nearby vertices of the same part"""
    ar = np.zeros(NV); f = T; g = np.linalg.norm(np.cross(X[f[:, 1]] - X[f[:, 0]], X[f[:, 2]] - X[f[:, 0]]), axis=1); [np.add.at(ar, f[:, k], g) for k in range(3)]
    out = A.copy(); tr = cKDTree(X)
    for p in np.unique(part):
        i = np.where(part == p)[0]; tr = cKDTree(X[i]); 
        for s in range(0, len(i), 2000):
            b = i[s:s + 2000]; dist, nb = tr.query(X[b], k=min(96, len(i)), distance_upper_bound=sig * 2.6); ok = np.isfinite(dist); nb = i[np.where(ok, nb, 0)]
            w = np.where(ok, np.exp(-(np.where(ok, dist, 0) / sig) ** 2 / 2), 0) * ar[nb] * np.clip((n[nb] * n[b][:, None]).sum(-1) + .35, 0, 1); w[:, 0] += 1e-9
            out[b] = (A[nb] * w[..., None]).sum(1) / w.sum(1)[:, None]
    return out
def run():
    f = ict.CACHE + '/transfer.npz'
    if os.path.exists(f) and '-f' not in sys.argv: return dict(np.load(f))
    P, M = rig.build(); part = np.zeros(NV, int)
    for i, k in enumerate(PARTS): part[slice(*ict.V[k])] = i
    part[part == 1] = 0
    A, X, n = bake(P, 768); lo = {s: scatter(A, X, n, part, s) for s in (.07, .16, .42)}
    R = lo[.16] * .45 + lo[.42] * .55; G = lo[.07] * .45 + lo[.16] * .55; Bc = lo[.07]
    # log occlusion change per curve, seen from a broad front light
    base, _, n0 = bake(P, 512, 1, False); ref = lambda n: (np.maximum(n @ LD, 0) * .75 + .3)[:, None]
    def vis(P, r=384): a, x, nn = bake(P, r, 1, False, 1); a = a / ref(nn); return scatter(a, x, nn, part, .14)[:, 0]
    v0 = vis(P, 512); occ = {}
    two = {'eyeBlink': 1.18, 'mouthSmile': 1, 'browDown': 1, 'eyeSquint': 1, 'cheekSquint': 1, 'eyeLookDown': 1, 'eyeLookUp': 1, 'eyeWide': 1, 'noseSneer': 1, 'mouthFrown': 1, 'mouthPress': 1, 'mouthUpperUp': 1, 'mouthLowerDown': 1, 'mouthStretch': 1, 'mouthDimple': 1}
    side = {'_L': shape.ss(-.35, .35, P[:NV, 0]), '_R': shape.ss(.35, -.35, P[:NV, 0])}
    for k, s in two.items():
        l = np.log((vis(P + s * (M[k + '_L'] + M[k + '_R'])) + .012) / (v0 + .012))
        for e in side: occ[k + e] = l * side[e]
    for k in ('jawOpen', 'mouthPucker', 'mouthFunnel', 'mouthRollLower', 'mouthRollUpper', 'mouthShrugLower', 'mouthShrugUpper'): occ[k] = np.log((vis(P + M[k]) + .012) / (v0 + .012))
    j = np.log((vis(P + M['jawOpen'] + .8 * M['mouthClose']) + .012) / (v0 + .012)); occ['mouthClose'] = (j - occ['jawOpen']) / .8
    for k, l in occ.items():
        m = np.linalg.norm(M.get(k)[:NV], axis=1); g = shape.ss(.004, .06, scatter(m[:, None], X, n, part, .5)[:, 0]); occ[k] = np.clip(l * g, -3, 3)
    np.savez(f, R=R, G=G, B=Bc, A=A, on=np.array(list(occ)), o=np.stack(list(occ.values())), v0=v0); return dict(np.load(f))
if __name__ == '__main__':
    import time; t0 = time.time(); r = run(); print(time.time() - t0, {k: v.shape for k, v in r.items()}, np.abs(r['R']).max(0).round(2))
    P, M = rig.build(); import clay; from PIL import Image
    a = r['A'][:, 0] / .282095; b = np.concatenate([a, np.ones(26719 - NV)]) if NV < 26719 else a; print('ao', np.percentile(a[:9409], [1, 10, 50, 90]))
