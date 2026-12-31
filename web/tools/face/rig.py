"""The cage and its curves on Amanda's identity: neutral with lips closed, warped morph deltas, correctives. Cached."""
import numpy as np, ict, shape, os
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
D = shape.D; q = D['q']; EXN = D['exn'].tolist(); w, B, P0, EYES = shape.amanda(); C0 = shape.ruler()                  # C0: the same vertices on the head the masks were written for
TD = float((P0[D['lm'][[62, 66]], 1] - C0[D['lm'][[62, 66]], 1]).mean()) - .04; MOU = slice(14062, 21451); PW = P0.copy(); P0[MOU] = C0[MOU] + [0, TD, 0]                          # gums, tongue and teeth hang from the lips
SKIN = slice(0, 14062)                                # face, head, mouth socket, eye sockets: the subdivided shell
ER = 1.548 * (1 + shape.EYESCALE)                                            # radius of the eyeball we draw
ss = shape.ss
def lipline(P):
    a = P[D['lm'][[60, 61, 62, 63, 64]]]; b = P[D['lm'][[60, 67, 66, 65, 64]]]; m = (a + b) / 2; return m
def lipgap(P, xs=np.linspace(-1.7, 1.7, 35), full=False):
    """vertical gap between the lips along x, from the shell itself. Upper/lower are labelled once, in the neutral."""
    out = []
    for x in xs:
        u = UP[np.abs(P[UP, 0] - x) < .16]; l = LO[np.abs(P[LO, 0] - x) < .16]
        out.append(P[u, 1].min() - P[l, 1].max() if len(u) and len(l) else np.nan)
    return np.array(out)
m0 = lipline(P0); _y = np.interp(P0[:, 0], m0[:, 0], m0[:, 1]); _z = np.interp(P0[:, 0], m0[:, 0], m0[:, 2])
near = np.zeros(len(P0), bool); near[:11248] = True
near &= (np.abs(P0[:, 0]) < 2.6) & (np.abs(P0[:, 1] - _y) < .8) & (P0[:, 2] > _z - .35)
_j = -D['ex'][EXN.index('jawOpen')][:, 1]; LOW = _j > .5 * _j[D['lm'][57]]                    # which lip a vertex belongs to: the one that drops with the jaw
UP = np.where(near & ~LOW)[0]; LO = np.where(near & LOW)[0]
def seal(P, over=.006):
    """displacement that brings both lips to the slit's mid line, fading over ~1 cm"""
    xs = np.linspace(-2.1, 2.1, 43); g = lipgap(P, xs); g = np.nan_to_num(g, nan=0); 
    from scipy.ndimage import gaussian_filter1d
    g = gaussian_filter1d(g, 1.2); gx = np.interp(P[:, 0], xs, g, 0, 0) + over * (np.abs(P[:, 0]) < 2) + (over > .03) * .012 * np.exp(-((P[:, 0] - .1) / .6) ** 2)
    up = np.array([P[UP[np.abs(P[UP, 0] - x) < .16], 1].min() for x in xs]); mid = gaussian_filter1d(up, 1.) - g / 2; yl = np.interp(P[:, 0], xs, mid)
    zf = np.interp(P[:, 0], xs, [P[UP[np.abs(P[UP, 0] - x) < .16], 2].max() for x in xs])
    d = P[:, 1] - yl; dz = np.maximum(zf - 1.1 - P[:, 2], 0); f = np.exp(-(d / .55) ** 2 - (dz / .5) ** 2) * (np.arange(len(P)) < 14062)
    sg = np.zeros(len(P)); lab = P0[:, 1] - _y; sg[:] = np.where(np.where(np.abs(lab) < .8, ~LOW, lab > 0), -1, 1)
    out = np.zeros_like(P); out[:, 1] = sg * np.maximum(gx, 0) / 2 * f; return out
FOLD = np.array([[1.50, -.35], [2.15, -.95], [2.80, -1.75], [3.25, -2.6], [3.35, -3.4]])
def fold(P, sg):
    """distance to the nose-to-mouth line in the picture plane, how far along it (0..1), and which side (cheek > 0)"""
    p = P[:, :2] * [sg, 1]; best = np.full(len(P), 9.); t = np.zeros(len(P)); side = np.zeros(len(P)); n = len(FOLD) - 1
    for i in range(n):
        a, b = FOLD[i], FOLD[i + 1]; ab = b - a; u = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1); r = p - a - u[:, None] * ab; d = np.linalg.norm(r, axis=1); m = d < best; best = np.where(m, d, best); t = np.where(m, (i + u) / n, t); side = np.where(m, ab[0] * r[:, 1] - ab[1] * r[:, 0], side)
    return best, t, side
def build():
    f = ict.CACHE + '/rig.npz'; src = max(os.path.getmtime(x) for x in (__file__, shape.__file__))
    if os.path.exists(f) and os.path.getmtime(f) > src:
        z = np.load(f); return z['P'], {n: d for n, d in zip(z['n'], z['d'])}
    P = P0 + seal(P0); P = P + seal(P, .032); M = {}
    for n in EXN:
        if n.startswith('PupilDilate'): continue
        M[n] = (w(B + D['ex'][EXN.index(n)].astype('f8')) - PW)          # against the warped head, not the one whose teeth have been hung
    # expressions need brows that really move: the inner ends rise and slant, the frown pulls in and down
    ax = np.abs(C0[:, 0]); top = ss(4.2, 6.2, C0[:, 1])
    for sd in ('_L', '_R'):
        M['browInnerUp' + sd] *= (1 + top * (1.05 * ss(4.4, 1.8, ax) + .1))[:, None]; M['browDown' + sd] *= (1 + .55 * top)[:, None]; M['browDown' + sd][:, 0] *= 1 + .6 * top; M['browOuterUp' + sd] *= (1 + .25 * top)[:, None]
    # a smile is more than two corners: apples of the cheeks, the fold from nostril to mouth, lower lids up, corners tucked, upper lip drawn thin
    nr = ict.vnormals(P0[:9409], ict.tris(q[slice(*ict.P['face'])])); nr = np.concatenate([nr, np.zeros((len(C0) - 9409, 3))]); g = lambda c, r: np.exp(-(((C0 - c) / r) ** 2).sum(1))
    for sd, sg in (('_L', 1), ('_R', -1)):
        S = M['mouthSmile' + sd]; k = g([sg * 2.5, -3.1, 10.3], [1.6, 1.2, 2.]); S *= 1 - k[:, None] * [-.34, .32, -.10]; S *= 1 - g([0, -3.2, 11.], [1.5, 1.0, 2.])[:, None] * [0, .72, 0]; S *= 1 - g([sg * 4.4, .2, 9.], [1.9, 2.2, 3.])[:, None] * [.55, 0, 0]      # out and back round the jaw more than up; the middle stays down, so the line curves
        S += .28 * M['cheekSquint' + sd] + .05 * M['eyeSquint' + sd] + .16 * M['mouthRollUpper'] * ss(-1.2, 1.2, sg * C0[:, 0])[:, None]
        S += nr * (.24 * g([sg * 3.75, .35, 9.3], [1.35, 1.15, 2.]))[:, None] + np.array([0, .10, 0]) * g([sg * 3.6, 0, 9.4], [1.5, 1.3, 2.])[:, None]
        d, t, side = fold(C0, sg); on = ss(0, .12, t) * ss(1, .8, t) * (C0[:, 2] > 7.5); S += nr * (on * (-.085 * np.exp(-(d / .20) ** 2) + .075 * np.exp(-((d - .50) / .34) ** 2) * (side > 0)))[:, None]
        S -= nr * (.11 * g([sg * 2.95, -3.0, 10.0], [.42, .40, 1.]))[:, None]
    both = seal(P + M['mouthSmile_L'] + M['mouthSmile_R'], .035); half = ss(-1.2, 1.2, C0[:, 0])[:, None]; M['mouthSmile_L'] += both * half; M['mouthSmile_R'] += both * (1 - half)      # lips stay together through any silent smile
    # as the jaw drops the lower lip turns out a little and its inner rim stays back (depth only: the gap is not touched)
    M['jawOpen'][:, 2] += np.where(np.arange(len(C0)) < 9409, .22 * g([0, -4.0, 11.2], [1.5, .42, 1.6]) - .10 * g([0, -3.25, 11.3], [1.5, .30, 1.4]) * LOW, 0)
    # ICT's gums carry a tongue, but no curve moves it. up: tip to the ridge behind the teeth (L T D N). out: between the teeth (TH)
    i = np.arange(14062, 17039); x, y, z = C0[i].T; gq = D['q'][slice(*ict.P['gums'])]; e = np.concatenate([gq[:, [j, (j + 1) % 4]] for j in range(4)]); e = e[(e >= 14062).all(1)] - 14062; ok = (z > 6.6) & (y > -4.55) & (M['jawOpen'][i, 1] < -.2); e = e[ok[e].all(1)]
    lab = connected_components(coo_matrix((np.ones(len(e)), e.T), shape=(len(i),) * 2), directed=False)[1]; seed = np.argmin(((C0[i] - [0, -3.1, 8.3]) ** 2).sum(1)); body = (lab == lab[seed]) * ss(-4.68, -4.32, y)      # everything above the floor of the mouth that hangs together with the blade
    tip = body * ss(6.4, 9.7, z)
    M['tongueUp'] = np.zeros_like(C0); M['tongueUp'][i] = np.stack([-.18 * x * tip, 1.35 * tip ** 1.6, -.10 * tip], 1); M['tongueOut'] = np.zeros_like(C0); M['tongueOut'][i] = np.stack([-.10 * x * tip, .42 * tip, .95 * body * ss(5., 9.0, z)], 1)
    # ICT spreads tiny noise over the whole mesh: cut it
    for n, d in M.items(): m = np.linalg.norm(d, axis=1); d *= ss(.0015, .006, m)[:, None]
    # her face at rest: a trace of a smile, lids not quite wide. In the shape, so no curve has to know
    rest = dict(mouthSmile_L=.04, mouthSmile_R=.06, eyeSquint_R=.03); P = P + sum(M[k] * v for k, v in rest.items()); P = P + seal(P, .02)
    a, b = ict.P['gums'][0], len(P); up = np.zeros(len(P), bool); up[14062:] = M['jawOpen'][14062:, 1] > -.05; tv = np.unique(D['q'][slice(*ict.P['teeth'])]); gv = np.arange(14062, 17039); keep = np.zeros(len(P), bool); keep[tv[tv >= 0]] = True; keep[gv] = True; P[up & keep] += [0, .11, .02]
    q4 = D['q'][slice(*ict.P['teeth'])]; e = np.concatenate([q4[:, [j, (j + 1) % 4]] for j in range(4)]); e = e[(e >= 0).all(1)]; lab = connected_components(coo_matrix((np.ones(len(e)), e.T), shape=(len(P),) * 2), directed=False)[1]; tv = tv[tv >= 0]
    for c in np.unique(lab[tv]):                          # each upper front tooth a hair wider and squarer at the edge, so the row reads as a row and not as pegs
        v = tv[lab[tv] == c]; m = P[v].mean(0)
        if not up[v].all() or abs(m[0]) > 2.3: continue
        a = np.arctan2(m[0], 2.6); tan = np.array([np.cos(a), 0, -np.sin(a)]); P[v] += ((P[v] - m) @ tan)[:, None] * tan * .035
        edge = -3.40 + TD + .022 * m[0] ** 2 + .025 * (abs(m[0]) > .75) * (abs(m[0]) < 1.25); edge += .018 * np.sin(m[0] * 9.1 + 1.3); k = (.62 if abs(m[0]) < 1.2 else .9) * ss(edge + (.30 if abs(m[0]) < 1.2 else .42), edge + .08, P[v, 1]); P[v, 1] = P[v, 1] * (1 - k) + (edge + .25 * np.maximum(P[v, 1] - edge, 0)) * k
    P = P + 0          # upper teeth sit a touch higher: talking shows their edge, not the row
    np.savez(f, P=P, n=np.array(list(M)), d=np.stack(list(M.values()))); return P, M
if __name__ == '__main__':
    print('neutral before', lipgap(P0)[::5].round(3)); P, M = build(); print('neutral after', lipgap(P)[::5].round(3))
    for n in ('mouthPress_L', 'mouthRollLower', 'mouthRollUpper', 'mouthPucker', 'mouthFunnel', 'mouthSmile_L', 'jawOpen', 'mouthClose', 'mouthShrugLower'): print(n, lipgap(P + M[n])[::5].round(3))
    print('press both', lipgap(P + M['mouthPress_L'] + M['mouthPress_R'])[::5].round(3))
    t = ict.tris(np.concatenate([q[slice(*ict.P[k])] for k in ('face', 'head')])); print(len(M), 'morphs')
    for n in ('eyeBlink_L', 'eyeLookDown_L'): 
        c, r = EYES[0]; d = np.linalg.norm((P + M[n])[:9409] - c, axis=1); print(n, 'deepest', d.min())
