"""Amanda's head. FROZEN once published.

her.npz is our own fit to Rob's picture of her: weights for the first 50 identity shapes of ICT-FaceKit, and small
smooth corrections at some eighty marks read off the picture by eye. No mesh, texture or file of hers is in it.
The older, invented head further down stays as a ruler: masks for the smile, the folds and the make-up are written in
its centimetres, and the topology is the same, so they are evaluated there and used here."""
import os, numpy as np, ict
D = ict.load(); BASE = D['base']; LM = D['lm']
ER = 1.502
def ss(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def make(idw, o):
    """returns (warp function on points that already include identity, neutral)"""
    base = BASE + o.get('wide', .10) * (D['ex'][list(D['exn']).index('eyeWide_L')] + D['ex'][list(D['exn']).index('eyeWide_R')]) + np.tensordot(np.array(list(idw.values())), D['ids'][list(idw.keys())].astype('f8'), 1)
    L = base[LM]; f = o.get('fem', .3); src = []; dst = []
    def mv(ids, dx=0, dy=0, dz=0):
        for i in ids:
            p = L[i]; s = np.sign(p[0]) if abs(p[0]) > .15 else 0; src.append(p); dst.append([s * dx, dy, dz])
    mv((0, 1, 2, 14, 15, 16)); j = o.get('jaw', f); c = o.get('chin', f); mv((3, 13), -.45 * j); mv((4, 12), -.8 * j, .10 * j); mv((5, 11), -.9 * j, .25 * j); mv((6, 10), -.7 * c, .35 * c)
    mv((7, 9), -.42 * c, .22 * c, .22 * f); mv((8,), 0, .22 * f, .40 * f)
    b = o.get('brow', .25); mv((17, 26, 18, 25), 0, b * f, -.10 * f); mv((19, 20, 23, 24), 0, b * .9 * f, -.30 * f); mv((21, 22), 0, b * .4 * f, -.35 * f)
    mv((27,), 0, 0, -.25 * f); mv((28,), 0, 0, -.2 * f); mv((29,), 0, .05 * f, -.12 * f); mv((30,), 0, .12 * f + o.get('tipy', 0), -.3 * f)
    mv((31, 35), -.34 * f - o.get('nosew', 0), .05 * f); mv((32, 34), -.18 * f - o.get('nosew', 0) * .5, .06 * f); mv((33,), 0, .08 * f)
    mv((36, 39, 42, 45, 37, 38, 43, 44, 40, 41, 46, 47))
    li = o.get('lips', 0.); w = o.get('mouthw', 0.)
    mv((48, 54), w, o.get('corner', 0)); bow = o.get('bow', 0); mv((50, 52), 0, .10 * li + bow, .10 * li); mv((51,), 0, .08 * li - bow * .55, .10 * li - bow * .3); mv((49, 53), w * .5, .06 * li, .05 * li)
    mv((56, 57, 58), 0, -.10 * li, .14 * li); mv((55, 59), w * .5, -.05 * li, .06 * li); mv(range(60, 68))
    src = np.array(src); dst = np.array(dst)
    phi = lambda a, b: np.exp(-((a[:, None] - b[None]) ** 2).sum(-1) / (2 * 1.8 ** 2))
    W = np.linalg.solve(phi(src, src) + .04 * np.eye(len(src)), dst)
    nk = o.get('neck', .12); hd = o.get('cran', 0.); asym = o.get('asym', 1.)
    ECS = [(L[36:42]).mean(0), (L[42:48]).mean(0)]
    def warp(P):
        Q = P + phi(P, src) @ W
        bk = ss(3.5, -3, P[:, 2]); k = 1 - (ss(-11.5, -5.5, P[:, 1]) * (1 - bk) + bk * ss(-9.5, -1.0, P[:, 1])); Q[:, 0] *= 1 - nk * k; Q[:, 2] -= (Q[:, 2] + 1.5) * nk * .5 * k; Q[:, 1] -= .4 * k
        # ears a touch closer to the head
        e = ss(7.0, 7.9, np.abs(P[:, 0])) * ss(-4, -2, P[:, 1]) * ss(9, 6.5, P[:, 1]); Q[:, 0] -= e * np.sign(P[:, 0]) * (np.abs(Q[:, 0]) - 7.0) * .22
        nr = np.radians(o.get('nosedown', 0.)); c0 = np.array([0, 2.2, 10.3]); g = np.exp(-((P[:, 0] / 1.9) ** 2 + ((P[:, 1] - .2) / 1.75) ** 2) ** 1.5) * ss(9.2, 11.2, P[:, 2]) * nr     # tip turned down
        y, z = Q[:, 1] - c0[1], Q[:, 2] - c0[2]; Q[:, 1], Q[:, 2] = c0[1] + y * np.cos(g) - z * np.sin(g), c0[2] + y * np.sin(g) + z * np.cos(g)
        t = np.exp(-((P[:, 1] - 8.2) / 2.6) ** 2) * ss(-2, 3.5, P[:, 2]) * ss(3.0, 6.5, np.abs(P[:, 0])); Q[:, 0] *= 1 - o.get('temple', 0.) * t
        jw = np.exp(-((P[:, 1] + 3.6) / 1.9) ** 2 - ((P[:, 2] - 3.4) / 3.2) ** 2) * ss(4.0, 6.0, np.abs(P[:, 0])); Q[:, 0] += np.sign(P[:, 0]) * o.get('gonial', 0.) * jw
        for c, sg in zip(ECS, (-1, 1)):             # the whole eye, ball and lids, a little larger and a little nearer the nose
            d = P - c - [0, 0, -1.2]; g = np.exp(-(np.maximum(np.linalg.norm(d * [1, 1.1, .8], axis=1) - 1.7, 0) / .9) ** 2) * ss(2, 5.5, P[:, 2]); Q += d * (o.get('eyescale', 0.) * g)[:, None]; Q[:, 0] -= sg * o.get('eyein', 0.) * g
        es = o.get('eyes', .06)                     # eye openings a little larger, ball unchanged
        for c in ECS:
            d = P - c; g = np.exp(-(np.maximum(np.linalg.norm(d * [.8, 1.1, .8], axis=1) - 1.5, 0) / .8) ** 2) * ss(4, 6, P[:, 2]); Q[:, 0] += d[:, 0] * es * g; Q[:, 1] += d[:, 1] * es * .6 * g
        u = ss(6, 13, P[:, 1]); Q[:, 0] *= 1 - hd * u
        if asym:                                    # nobody is symmetric: a slow, sub-2 mm drift
            x, y = P[:, 0], P[:, 1]; g = np.exp(-(y / 7.) ** 2) * ss(4, 8, P[:, 2]) * asym
            m = np.exp(-(((x - 2.3) / 1.6) ** 2 + ((y + 4.2) / 1.3) ** 2)) * ss(4, 8, P[:, 2]) * asym
            b = np.exp(-(((x - 3.4) / 2.4) ** 2 + ((y - 6.2) / 1.1) ** 2)) * ss(4, 7, P[:, 2]) * asym
            nz = np.exp(-((x / 1.6) ** 2 + ((y - .2) / 1.8) ** 2)) * ss(8, 10, P[:, 2]) * asym
            tl = np.exp(-(((x + 4.6) / 1.5) ** 2 + ((y - 5.7) / .9) ** 2)) * ss(4, 7, P[:, 2]) * asym; al = np.exp(-(((x + 1.35) / .75) ** 2 + ((y + .1) / .9) ** 2)) * ss(8, 10, P[:, 2]) * asym
            Q[:, 0] += .07 * g + .075 * nz - .055 * al; Q[:, 1] += -.055 * m + .125 * b - .06 * tl + .045 * al
        yy = [-15, -14, -13, -12, -11.3, -10.6, -10, -9, -8, -7, -6, -5, -4.2]                       # the neck a column, not a funnel: half width wanted / half width there
        k = np.interp(Q[:, 1], yy, np.array([6.25, 6.45, 6.05, 5.15, 4.78, 4.62, 4.56, 4.54, 4.58, 4.66, 4.88, 5.45, 5.95]) / [6.25, 6.35, 5.85, 4.45, 3.75, 3.35, 3.40, 3.85, 4.30, 4.75, 5.15, 5.6, 5.95]); Q[:, 0] *= 1 + (k - 1) * ss(7, 4.5, Q[:, 2]) * o.get('column', 1.)
        return Q
    return warp, base
# ---- the frozen choice -------------------------------------------------------------------------
IDW = {0: .47, 1: 1.02, 2: -.53, 3: .6, 4: .21, 5: .74, 6: 1.08, 7: -.54, 8: -.47, 9: 1.3, 10: -.13, 11: .36, 12: .02, 13: -.37, 14: 1.11,
       15: .55, 16: -.72, 17: .71, 18: .1, 19: .02, 20: -.17, 21: -.69}
OPT = dict(fem=1.0, jaw=.84, chin=.50, neck=.46, lips=1.25, corner=.09, cran=.06, wide=.04, nosew=.10, eyes=.10, tipy=-.10, nosedown=5.5, brow=.05, temple=.045, gonial=.02, eyescale=.065, eyein=.09, mouthw=-.12, bow=.05)
def ball(b, k):
    E = b[slice(*ict.V[k])][:770]; s = np.linalg.lstsq(np.c_[2 * E, np.ones(len(E))], (E ** 2).sum(1), rcond=None)[0]; return s[:3], np.sqrt(s[3] + s[:3] @ s[:3])
def ruler():
    """the first head, vertex for vertex: where masks are written"""
    w, b = make(IDW, OPT); return w(b)
HER = dict(np.load(os.path.dirname(os.path.abspath(__file__)) + '/her.npz')); SHIFT = np.array([0, -.09, .10])
from scipy.spatial import cKDTree
SG = np.array([-1., 1, 1]); MIR = cKDTree(BASE).query(BASE * SG)[1]
def _nose(P, deg, c0=np.array([0, 2.2, 10.3])):
    g = np.exp(-((P[:, 0] / 1.9) ** 2 + ((P[:, 1] - .2) / 1.75) ** 2) ** 1.5) * ss(9.2, 11.2, P[:, 2]) * np.radians(deg); y, z = P[:, 1] - c0[1], P[:, 2] - c0[2]; Q = P.copy()
    Q[:, 1] = c0[1] + y * np.cos(g) - z * np.sin(g); Q[:, 2] = c0[2] + y * np.sin(g) + z * np.cos(g); return Q
EYESCALE = .062                                         # radius of the ball we draw against ICT's
def amanda(asym=.45):
    """warp, identity base (pre-warp), final neutral, eyes [(centre, radius)] L,R"""
    sym = lambda d: .5 * (d + d[..., MIR, :] * SG); n = len(HER['ids']); b = _nose(.5 * (BASE + BASE[MIR] * SG), float(HER['nose'])) + np.tensordot(HER['ids'].astype('f8'), sym(D['ids'][:n].astype('f8')), 1)
    eyes0 = [ball(b, k) for k in ('eyeL', 'eyeR')]; nets = []
    for k in range(5):
        s, d, (g, lam) = HER[f's{k}'].astype('f8'), HER[f'd{k}'].astype('f8'), HER[f'p{k}']; K = np.exp(-((s[:, None] - s[None]) ** 2).sum(-1) / (2 * g * g)); nets.append((s, np.linalg.solve(K + lam * np.eye(len(s)), d), g))
    def warp(P):
        Q = P.copy()
        for s, W, g in nets: Q = Q + np.concatenate([np.exp(-((p[:, None] - s[None]) ** 2).sum(-1) / (2 * g * g)) @ W for p in np.array_split(Q, 1 + len(Q) // 4000)])
        for c, r in eyes0:                              # a lid moved across the ball stays on the ball
            a = np.linalg.norm(P - c, axis=1); d = Q - c; e = np.maximum(np.linalg.norm(d, axis=1), 1e-6); k = ss(r * 1.45, r * 1.12, a); Q = c + d * (1 + (a / e - 1) * k)[:, None]
        Q = Q + SHIFT; x, y, z = P.T; m = np.abs(Q[:, 0])
        k = np.interp(Q[:, 1], [-16, -13.5, -12, -11, -6.5, -4.6], [1, .96, .925, .905, .905, 1.]); Q[:, 0] *= 1 + (k - 1) * ss(7, 4.5, Q[:, 2])          # a long slim neck
        m = np.abs(Q[:, 0]); e = ss(-3.4, -1.8, y) * ss(4.8, 3.4, z); f = np.where(m > 6.5, 6.5 + 1.05 * np.tanh((m - 6.5) / 1.05), m); Q[:, 0] = np.sign(Q[:, 0]) * (m + (f - m) * e)     # the sides of the skull drawn in and the ears flat against it, under the hair
        if asym:                                        # nobody is symmetric, and she hardly is not
            f = ss(4, 8, P[:, 2]) * asym; al = np.exp(-(((x + 1.6) / .75) ** 2 + ((y + .2) / .9) ** 2)) * f; b_ = np.exp(-(((x - 3.4) / 2.4) ** 2 + ((y - 6.2) / 1.1) ** 2)) * f; mc = np.exp(-(((x - 2.3) / 1.6) ** 2 + ((y + 3.9) / 1.3) ** 2)) * f
            Q[:, 0] += .05 * np.exp(-(y / 7.) ** 2) * f - .05 * al; Q[:, 1] += .11 * b_ - .05 * mc + .04 * al
        return Q
    P = warp(b); return warp, b, P, [(warp(c[None])[0], r) for c, r in eyes0]
PIVOT = np.array([0, -2.5, -1.0])
