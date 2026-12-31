"""Amanda's skin, painted from nothing: colour as melanin and blood over a base, relief from pores, lines and lip creases.
Everything is evaluated in 3D on the frozen head, so there are no seams and nobody's photograph is in it."""
import numpy as np, ict, rig, shape, os, sys, transfer, strands
from scipy.ndimage import map_coordinates, gaussian_filter, spline_filter
from scipy.spatial import cKDTree
from scipy.interpolate import CubicSpline
from matplotlib.path import Path
from PIL import Image
W = os.path.dirname(os.path.abspath(__file__)) + '/../../assets/face/'; ss = shape.ss
P, M = rig.build(); D = rig.D; L = P[D['lm']]; vt = D['vt']
rng = np.random.default_rng(4); LAT = [spline_filter(rng.random((48, 48, 48)), order=2, mode='grid-wrap') for _ in range(3)]
def noise(X, f, k=0, off=0.): return map_coordinates(LAT[k], ((X * f + off + 11.3) % 48).T, order=2, prefilter=False, mode='grid-wrap')
def fbm(X, f, o=4, g=.5, k=0): 
    s = 0; a = 1; t = 0
    for i in range(o): s = s + a * (noise(X, f * 2.03 ** i, (k + i) % 3, i * 7.7) - .5); t += a; a *= g
    return s / t * 2
def raster(N, key, tile):
    """texel -> triangle and weights over one uv tile"""
    q = np.concatenate([D['q'][slice(*ict.P[k])] for k in key]); qt = np.concatenate([D['qt'][slice(*ict.P[k])] for k in key]); t = ict.tris(q); tu = vt[ict.tris(qt)] - [tile, 0]
    ti = np.full((N, N), -1, np.int32); bw = np.zeros((N, N, 3), 'f4'); xy = np.stack([tu[..., 0] * N - .5, (1 - tu[..., 1]) * N - .5], -1)
    for i, T in enumerate(xy):
        x0, y0 = np.floor(T.min(0)).astype(int) - 1; x1, y1 = np.ceil(T.max(0)).astype(int) + 1; x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, N - 1), min(y1, N - 1)
        if x1 < x0 or y1 < y0: continue
        X, Y = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1)); d = (T[1, 1] - T[2, 1]) * (T[0, 0] - T[2, 0]) + (T[2, 0] - T[1, 0]) * (T[0, 1] - T[2, 1])
        if abs(d) < 1e-9: continue
        a = ((T[1, 1] - T[2, 1]) * (X - T[2, 0]) + (T[2, 0] - T[1, 0]) * (Y - T[2, 1])) / d; b = ((T[2, 1] - T[0, 1]) * (X - T[2, 0]) + (T[0, 0] - T[2, 0]) * (Y - T[2, 1])) / d; c = 1 - a - b
        m = (a >= -1e-6) & (b >= -1e-6) & (c >= -1e-6); ti[Y[m], X[m]] = i; bw[Y[m], X[m]] = np.stack([a[m], b[m], c[m]], -1)
    return t, ti, bw
def blob(X, c, r): d = (X - np.asarray(c)) / np.asarray(r); return np.exp(-(d ** 2).sum(-1))
def blobs(X, cs, r): return sum(blob(X, c, r) for c in cs)
def mir(x, y, z): return [(x, y, z), (-x, y, z)]
nose, chin = L[30], L[8]
lipO = np.concatenate([CubicSpline(np.arange(7), L[48:55])(np.linspace(0, 6, 60)), CubicSpline(np.arange(7), L[[54, 55, 56, 57, 58, 59, 48]])(np.linspace(0, 6, 60))[1:-1]])
lashV = [P[slice(*ict.V[k])] for k in ('lashL', 'lashR')]
def lashroots():
    o = []
    for k in ('lashL', 'lashR'):
        a, b = ict.P[k]; v = D['q'][a:b].ravel(); u = vt[D['qt'][a:b].ravel()]; r = (1 - u[:, 1]) * 6 % 1; s = np.floor((1 - u[:, 1]) * 6)
        for sh in range(6): m = s == sh; q = r[m]; o.append((np.unique(v[m][q < q.min() + .02]), sh))
    def line(ids):                                  # join the roots of each strip into a continuous line
        r = []
        for i in ids: V = P[i][np.argsort(P[i][:, 0])]; r.append(np.stack([np.interp(np.linspace(0, len(V) - 1, 160), np.arange(len(V)), V[:, c]) for c in range(3)], 1))
        return np.concatenate(r)
    return line([x for x, s in o if s < 3]), line([x for x, s in o if s >= 3])
RU, RL = lashroots(); tU, tL = cKDTree(RU), cKDTree(RL)
def paint(X, n, sd):
    """X (m,3) rest positions, sd scalp distance -> linear rgb, roughness, height (cm), cavity"""
    x, y, z = X.T; ax = np.abs(x); m = len(X); warp = X + .5 * np.stack([fbm(X, .7, 3, k=i) for i in range(3)], 1)
    front = ss(1, 5, z)
    # --- masks
    pl = Path(lipO[:, :2]).contains_points(X[:, :2]); dl, _ = cKDTree(lipO[:, :2]).query(X[:, :2]); sl = np.where(pl, dl, -dl) - .085 - .05 * (y < -3.4) + .022 * fbm(X, 3.2, 2) ; zl = np.interp(ax, [0, 1, 2, 2.5], [10.6, 10.4, 9.7, 9.4])
    lip = ss(-.17, .19, sl + .045 * fbm(X, 7., 3, .7, 1) - .05 * ss(1.4, 2.4, ax)) * (z > zl - .8); upper = y > np.interp(x, L[[60, 61, 62, 63, 64], 0], (L[[60, 61, 62, 63, 64], 1] + L[[60, 67, 66, 65, 64], 1]) / 2)
    du, _ = tU.query(X); dlo, _ = tL.query(X); 
    nosem = blob(X, nose + [0, .3, -.4], (1.5, 1.5, 2.2)); alae = blobs(X, mir(1.35, .15, 10.6), (.75, .8, 1.0)); cheek = blobs(warp, mir(4.3, .6, 8.6), (2.5, 1.9, 3.)); chinm = blob(warp, chin + [0, .9, .3], (1.5, 1.2, 2)); ears = ss(7.0, 7.6, ax) * (y < 5) * (y > -2) * (z < 3)
    under = blobs(X, mir(2.9, 1.75, 9.3), (1.5, .55, 1.6)); inner = blobs(X, mir(1.55, 3.1, 9.0), (.55, .7, 1.)); lids = blobs(X, mir(3.1, 4.55, 9.2), (1.7, .55, 1.4)); fore = ss(6.5, 8, y) * front; peri = np.exp(-np.maximum(-sl, 0) / .5) * (1 - lip) * front; phil = blob(X, (0, -1.6, 11.8), (.55, .6, 1.2))
    # --- pigment: h blood, e melanin
    mot = 1.45 * fbm(warp, .85, 5, .62); fine = fbm(X, 5.5, 4, .7, 1); micro = fbm(X, 17., 3, .8, 2)
    turn = .30 + .70 * ss(.12, .70, n[:, 2]); mot, fine, micro = mot * (.45 + .55 * turn), fine * turn, micro * turn            # seen edge on, blotches crowd into streaks
    h = .17 + .19 * nosem + .24 * alae + .20 * cheek + .10 * chinm + .26 * ears + .13 * inner + .13 * lids + .08 * peri - .10 * fore
    h = h * (1 + .45 * mot + .22 * fine) + .035 * mot + .035 * fine + .020 * micro
    patch = fbm(warp, .36, 4, .6, 2); mid = fbm(X, 1.9, 3, .65, 1) * turn; h += .055 * patch + .050 * mid
    cap = np.clip(1 - np.abs(fbm(warp, 3.4, 3, .6, 1)) * 9, 0, 1) ** 2; h += .055 * cap * (nosem + alae + .6 * cheek)
    e = .13 + .035 * fbm(warp, .55, 3, k=2) + .020 * fbm(X, 3.1, 4, .75) * turn + .012 * micro + .06 * lids + .03 * fore + .05 * peri * (~upper) + .03 * phil
    e += .032 * fbm(warp, .42, 4, .6, 1) + .018 * mid; blue = .30 * under + .22 * inner + .10 * lids
    # freckles: many faint, few clear, thick over nose and cheeks
    fz = np.clip(blob(X, nose + [0, 1.4, -1.5], (2.6, 1.7, 4)) + .8 * blobs(X, mir(3.7, 1.2, 9.), (2.0, 1.4, 3)) + .10 * front, 0, 1); 
    r2 = np.random.default_rng(9); pool = X[r2.choice(m, 60000)]; pz = np.clip(blob(pool, nose + [0, 1.4, -1.5], (2.6, 1.7, 4)) + .8 * blobs(pool, mir(3.7, 1.2, 9.), (2.0, 1.4, 3)) + .06 * ss(1, 5, pool[:, 2]), 0, 1); pts = pool[r2.random(len(pool)) < pz * .012]
    size = .028 + .045 * r2.random(len(pts)) ** 3; amp = .05 + .22 * r2.random(len(pts)) ** 3.5
    d, i = cKDTree(pts).query(X + .02 * np.stack([fbm(X, 9, 2, k=k) for k in range(3)], 1), k=3, workers=4); fr = (amp[i] * np.exp(-(d / size[i]) ** 2 * 1.1)).sum(1) * front * (1 - lip); e += fr
    for c, r, a in (((2.2, -1.35, 11.0), .055, 1.0), ((-4.6, .1, 8.9), .045, .8), ((3.2, -9.2, 5.0), .06, .9)):   # three small moles
        ti = np.argmin(((P[:11248] - c) ** 2).sum(1)); e += a * np.exp(-(np.linalg.norm(X - P[ti], axis=1) / r) ** 4)
    base = np.array([.74, .565, .475]); sb = np.array([.10, 1.02, .80]); se = np.array([.42, .86, 1.45]); bl = np.array([.55, .38, .12])
    c = base * np.exp(-h[:, None] * sb - e[:, None] * se - blue[:, None] * bl)
    # lips
    ang = x * 6.2 + .9 * fbm(X, 1.6, 2); crease = 1 - np.abs(2 * ((ang + .55 * fbm(X * [1, .35, .35], 3.2, 3, k=1)) % 1) - 1); crease2 = 1 - np.abs(2 * ((x * 15 + 1.5 * fbm(X * [1, .4, .4], 4., 2, k=2)) % 1) - 1)
    deep = np.where(upper, .02, 0.); wetl = ss(.12, .60, sl)
    lc = np.array([.585, .238, .212]) * np.exp(-(deep + .34 * wetl + .10 * fbm(X, 4, 3) + .15 * crease ** 4 + .06 * crease2 ** 6 + .05 * micro)[:, None] * np.array([.8, 1.5, 1.3])); mixl = (lip * (.78 + .10 * fbm(X, 2.2, 3, .6, 2)))[:, None]; c = c * (1 - mixl) + lc * mixl
    c *= (1 + .035 * np.exp(-((sl + .06) / .05) ** 2) * front * (z > zl - .8))[:, None]
    # lid margins, lash line, brow shade
    wl = np.exp(-(np.minimum(du, dlo) / .07) ** 2); c = c * (1 - .35 * wl[:, None] * np.array([.4, .75, .7])); c *= (1 - .72 * np.exp(-(du / .075) ** 2) * [.85, .9, .95][0])[:, None] ** 1.0; c *= (1 - .16 * np.exp(-(dlo / .05) ** 2))[:, None]
    br = np.zeros(m)
    for sg, ids in ((1, [22, 23, 24, 25, 26]), (-1, [21, 20, 19, 18, 17])):
        K = strands.browpath(L, sg, ids)
        cs = CubicSpline(np.linspace(0, 1, 5), K)(np.linspace(0, 1, 80)); dd, ii = cKDTree(cs).query(X); t = ii / 79; hw = .33 * ss(-.15, .25, t) * (1 - .68 * ss(.45, 1.02, t)); br = np.maximum(br, np.exp(-(dd / np.maximum(hw, .10)) ** 2 * 1.3) * ss(-.02, .14, t) * (1 - .8 * ss(.45, .98, t)))
    c *= 1 - .40 * br[:, None] * np.array([.75, .9, 1.])
    lidU = [np.poly1d(np.polyfit(RU[RU[:, 0] * g > 0][:, 0], RU[RU[:, 0] * g > 0][:, 1], 4)) for g in (1, -1)]; lidL = [np.poly1d(np.polyfit(RL[RL[:, 0] * g > 0][:, 0], RL[RL[:, 0] * g > 0][:, 1], 4)) for g in (1, -1)]
    xc = np.clip(ax, 1.75, 4.75); yu = np.where(x > 0, lidU[0](xc), lidU[1](-xc)); yl = np.where(x > 0, lidL[0](xc), lidL[1](-xc)); u = (ax - 3.15) / 1.55
    span = ss(-1.12, -.75, u) * ss(1.22, .85, u) * (z > 6.5); off = .34 * (1 - .35 * u ** 2) + .03 * fbm(X, 1.3, 2); dc = y - yu - off
    fold = np.exp(-(dc / .035) ** 2) * span; above = np.exp(-np.maximum(dc, 0) / .16) * (dc > 0) * span; c = c * (1 - .42 * fold[:, None] * [.75, .95, 1.] - .10 * above[:, None] * [.7, .95, 1.])
    bag = np.exp(-((y - yl + .62 - .10 * u) / .13) ** 2) * ss(-1.2, -.5, u) * ss(.9, .1, u) * (z > 6.5); c = c * (1 - .05 * bag[:, None] * [.7, 1., .9])
    # scalp under the hair
    s = ss(.6, 1.7, sd + .35 * fbm(X, 6., 2) + .5 * fbm(X * [1., .3, .3], 9., 2, k=1)); c = c * (1 - s[:, None] * .93) + np.array([.030, .018, .012]) * s[:, None] * .93
    # --- relief (cm) 
    r3 = np.random.default_rng(3); pool = X[r3.choice(m, 140000)]; oily = lambda Q: np.clip(.35 + .9 * blob(Q, nose + [0, .6, -.8], (1.7, 1.9, 2.6)) + .75 * blobs(Q, mir(2.6, .6, 9.9), (1.4, 1.5, 2)) + .35 * ss(6.5, 8, Q[:, 1]) + .4 * blob(Q, chin + [0, 1, 0], (1.5, 1, 2)), 0, 1.3)
    pts = pool[r3.random(len(pool)) < .30]; po = oily(pts) * (.5 + r3.random(len(pts))); d, i = cKDTree(pts).query(X, k=2, workers=4); pore = (po[i] * np.exp(-(d / (.017 + .010 * po[i])) ** 2)).sum(1) * (1 - lip)
    cell = np.abs(fbm(X, 7.5, 2, .6, 1)); cell2 = np.abs(fbm(X, 13., 2, .6, 2)); H = -.0038 * pore - .0021 * np.exp(-cell * 9) - .0010 * np.exp(-cell2 * 8) + .010 * fbm(X, 1.7, 3, .5) * front + .0028 * fbm(X, 4.5, 2)
    # expression lines, faint at thirty
    fl = sum(np.exp(-((y - yy - .10 * np.sin(x * .9 + p) - .12 * fbm(X, .8, 2)) / .045) ** 2) * ss(5.0, 2.2, ax) * a for yy, p, a in ((7.35, 0, .6), (8.3, 1.4, 1.), (9.2, 2.5, .7))); H -= .0035 * fl * front
    cf = sum(np.exp(-(((y - 3.35 - k * .42) - (ax - 5.1) * k * .28 - .06 * fbm(X, 2, 2)) / .035) ** 2) for k in (-1.5, -.6, .4, 1.3)) * ss(5.0, 5.4, ax) * ss(6.6, 5.8, ax) * (z > 4); H -= .0028 * cf
    ue = np.exp(-((((y - 2.35 + .055 * (ax - 3) ** 2) % .21) - .105) / .035) ** 2) * blobs(X, mir(3.0, 2.1, 9.4), (1.35, .42, 1.6)); H -= .0022 * ue * (1 + .8 * fbm(X, 3, 2))
    H -= .020 * np.exp(-(dc / .055) ** 2) * span + .005 * bag
    H += lip * (-.0105 * (1 - crease) ** 3 - .0035 * (1 - crease2) ** 2 * (~upper * .7 + .5) + .003 * fbm(X, 8, 2))
    cavity = 1 - np.clip(.42 * pore + .22 * np.exp(-cell * 9) + .25 * lip * (1 - crease) ** 3, 0, .7)
    rough = .48 - .09 * nosem - .05 * np.clip(alae, 0, 1) - .035 * fore + .03 * cheek + .09 * fine + .06 * micro + .085 * fbm(X, 1.5, 3, .6) + .07 * fbm(X, 3.6, 3, .6, 2) * turn + .10 * ss(-2.5, -4.5, y) * ss(1.5, 3.5, ax); rough = rough * (1 - lip) + (.29 - .05 * wetl + .06 * fbm(X, 7, 3)) * lip; rough = rough * (1 - np.exp(-(np.minimum(du, dlo) / .06) ** 2) * .35) + .2 * s
    return np.clip(c, .004, .95), np.clip(rough, .2, .9), H, cavity
def fill(a, m):
    """push colour out of the islands so mip maps do not bleed"""
    a = a.copy(); m = m.astype('f4')
    for s in (1.5, 4, 12, 40, 120): w = gaussian_filter(m, s); b = np.stack([gaussian_filter(a[..., k] * (m > 0), s) for k in range(a.shape[-1])], -1) / np.maximum(w, 1e-5)[..., None]; k = (m == 0) & (w > 1e-3); a[k] = b[k]; m = np.maximum(m, k.astype('f4'))
    return a
def tile(N, key, t):
    T, ti, bw = raster(N, key, t); ok = ti >= 0; tr = T[ti[ok]]; b = bw[ok].astype('f8'); X = (P[tr] * b[..., None]).sum(1); nn = ict.vnormals(P[:11248], ict.tris(np.concatenate([D['q'][slice(*ict.P[k])] for k in ('face', 'head')]))); n = (nn[tr] * b[..., None]).sum(1); sd = (transfer.SD[tr] * b).sum(1)
    c, r, H, cav = paint(X, n, sd); im = lambda v: (lambda z: (z.__setitem__(ok, v), z)[1])(np.zeros((N, N) + v.shape[1:], 'f8'))
    return ok, im(c), im(r), im(H), im(cav), im(X)
if __name__ == '__main__':
    N = int(sys.argv[1]) if len(sys.argv) > 1 else 2048
    ok, c, r, H, cav, X = tile(N, ('face',), 0); H = fill(H[..., None], ok)[..., 0]; Xf = fill(X, ok)
    du = (np.roll(H, -1, 1) - np.roll(H, 1, 1)) / 2; dv = (np.roll(H, 1, 0) - np.roll(H, -1, 0)) / 2; pu = np.linalg.norm(np.roll(Xf, -1, 1) - np.roll(Xf, 1, 1), axis=-1) / 2; pv = np.linalg.norm(np.roll(Xf, 1, 0) - np.roll(Xf, -1, 0), axis=-1) / 2
    g = np.stack([du / np.maximum(pu, .004), dv / np.maximum(pv, .004)], -1); print('slope p99', np.percentile(np.abs(g[ok]), [50, 90, 99])); g = np.clip(g * 3, -.98, .98) * ok[..., None]
    A = np.dstack([np.sqrt(c), r]); A = fill(A, ok); u8 = lambda a: np.clip(np.round(a * 255), 0, 255).astype('u1')
    Image.fromarray(u8(A), 'RGBA').save(W + 'skin.webp', quality=78, alpha_quality=50, method=6)
    Image.fromarray(u8(np.dstack([g * .5 + .5, fill(cav[..., None], ok)[..., 0]]))).save(W + 'relief.webp', quality=int(sys.argv[2]) if len(sys.argv) > 2 else 74, method=6)
    Image.fromarray(u8(np.sqrt(c))).resize((1024, 1024)).save(ict.CACHE + '/skin.jpg')
    ok, c, r, H, cav, X = tile(512, ('head',), 1); Image.fromarray(u8(fill(np.dstack([np.sqrt(c), r]), ok)), 'RGBA').save(W + 'skin2.webp', quality=84, method=6)
    print({f: os.path.getsize(W + f) for f in ('skin.webp', 'relief.webp', 'skin2.webp', 'face.bin.gz')})
