"""The cage and its curves on Amanda's identity: neutral with lips closed, warped morph deltas, correctives. Cached."""
import numpy as np, ict, shape, os
D = shape.D; q = D['q']; EXN = D['exn'].tolist(); w, B, P0, EYES = shape.amanda()
SKIN = slice(0, 14062)                                # face, head, mouth socket, eye sockets: the subdivided shell
ER = 1.548 * (1 + shape.OPT['eyescale'])                                            # radius of the eyeball we draw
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
def build():
    f = ict.CACHE + '/rig.npz'; src = max(os.path.getmtime(x) for x in (__file__, shape.__file__))
    if os.path.exists(f) and os.path.getmtime(f) > src:
        z = np.load(f); return z['P'], {n: d for n, d in zip(z['n'], z['d'])}
    P = P0 + seal(P0); P = P + seal(P, .032); M = {}
    for n in EXN:
        if n.startswith('PupilDilate'): continue
        M[n] = (w(B + D['ex'][EXN.index(n)].astype('f8')) - P0)
    # expressions need brows that really move: the inner ends rise and slant, the frown pulls in and down
    ax = np.abs(P0[:, 0]); top = ss(4.2, 6.2, P0[:, 1])
    for sd in ('_L', '_R'):
        M['browInnerUp' + sd] *= (1 + top * (1.05 * ss(4.4, 1.8, ax) + .1))[:, None]; M['browDown' + sd] *= (1 + .55 * top)[:, None]; M['browDown' + sd][:, 0] *= 1 + .6 * top; M['browOuterUp' + sd] *= (1 + .25 * top)[:, None]
    # ICT spreads tiny noise over the whole mesh: cut it
    for n, d in M.items(): m = np.linalg.norm(d, axis=1); d *= ss(.0015, .006, m)[:, None]
    # her face at rest: a trace of a smile, lids not quite wide. In the shape, so no curve has to know
    rest = dict(mouthSmile_L=.17, mouthSmile_R=.145, mouthDimple_L=.05, eyeSquint_L=.09, eyeSquint_R=.11, cheekSquint_L=.05, cheekSquint_R=.05); P = P + sum(M[k] * v for k, v in rest.items()); P = P + seal(P, .02)
    np.savez(f, P=P, n=np.array(list(M)), d=np.stack(list(M.values()))); return P, M
if __name__ == '__main__':
    print('neutral before', lipgap(P0)[::5].round(3)); P, M = build(); print('neutral after', lipgap(P)[::5].round(3))
    for n in ('mouthPress_L', 'mouthRollLower', 'mouthRollUpper', 'mouthPucker', 'mouthFunnel', 'mouthSmile_L', 'jawOpen', 'mouthClose', 'mouthShrugLower'): print(n, lipgap(P + M[n])[::5].round(3))
    print('press both', lipgap(P + M['mouthPress_L'] + M['mouthPress_R'])[::5].round(3))
    t = ict.tris(np.concatenate([q[slice(*ict.P[k])] for k in ('face', 'head')])); print(len(M), 'morphs')
    for n in ('eyeBlink_L', 'eyeLookDown_L'): 
        c, r = EYES[0]; d = np.linalg.norm((P + M[n])[:9409] - c, axis=1); print(n, 'deepest', d.min())
