"""cage + curves + light transfer + strands -> assets/face/face.bin.gz (one gzip stream, unpacked in the browser)"""
import numpy as np, json, gzip, os, ict, rig, shape, transfer, strands, hairdata
W = os.path.dirname(os.path.abspath(__file__)) + '/../../assets/face/'
P, M = rig.build(); TR = transfer.run(); D = rig.D; q = D['q']; qt = D['qt']; vt = D['vt']
# --- which cage vertices travel: skin shell, gums+tongue, teeth to the first molars, lash strips, tear film
keepT = [(17416, 18870), (19602, 21096)]                       # drop the 2nd and 3rd molars
rngs = dict(skin=(0, 14062), gums=(14062, 17039), teeth=keepT, lac=(24591, 24999), lash=(25351, 26719))
old = np.concatenate([np.arange(*r) for v in rngs.values() for r in (v if isinstance(v, list) else [v])]); new = np.full(len(P), -1); new[old] = np.arange(len(old)); NC = len(old)
counts = {}; o = 0
for k, v in rngs.items(): n = sum(b - a for a, b in (v if isinstance(v, list) else [v])); counts[k] = [o, o + n]; o += n
sec = {}; blob = []; size = 0; sizes = {}
def put(name, a):
    global size
    a = np.ascontiguousarray(a); b = a.tobytes(); pad = (-len(b)) % 4; sec[name] = [size, a.dtype.str[1:], int(a.size)]; blob.append(b + b'\0' * pad); size += len(b) + pad; sizes[name] = len(gzip.compress(b, 9))
zz = lambda x: ((x << 1) ^ (x >> 31)).astype(np.int64)
planes = lambda u: np.concatenate([(u & 255).astype('u1').ravel(), (u >> 8).astype('u1').ravel()])
# neighbours with a lower number, for prediction
QA = {k: q[slice(*ict.P[k])] for k in ict.P}
def quads(ks): a = np.concatenate([QA[k] for k in ks]); b = np.where(a >= 0, new[np.maximum(a, 0)], -1); m = (b[:, :3] >= 0).all(1) & ((a[:, 3] < 0) | (b[:, 3] >= 0)); return b[m], np.concatenate([qt[slice(*ict.P[k])] for k in ks])[m]
allq = np.concatenate([quads(k)[0] for k in (('face', 'head', 'socketM', 'socketEL', 'socketER'), ('gums', 'teeth'), ('lacL', 'lacR'))])
nb = [[] for _ in range(NC)]
for f in allq:
    f = [x for x in f if x >= 0]
    for a, b in zip(f, f[1:] + f[:1]): nb[max(a, b)].append(min(a, b))
nb = [sorted(set(x), reverse=True)[:3] or ([i - 1] if i else []) for i, x in enumerate(nb)]; pr = np.array([(x + [NC] * 3)[:3] for x in nb]); npn = np.maximum((pr < NC).sum(1), 1)
def predict(I):                                               # integer residual against the mean of up to 3 lower neighbours
    J = np.concatenate([I, np.zeros((1, I.shape[1]), I.dtype)]); s = J[pr].sum(1); return I - np.floor_divide(s, npn[:, None])
lo = P[old].min(0); st = (P[old].max(0) - lo) / 65535; I = np.round((P[old] - lo) / st).astype(np.int64); r = zz(((predict(I) + 32768) & 65535) - 32768)
put('pos', np.concatenate([planes(r[:, c]) for c in range(3)]))
sk, skt = quads(('face', 'head', 'socketM', 'socketEL', 'socketER')); oth, _ = quads(('gums', 'teeth')); lac, lact = quads(('lacL', 'lacR'))
def putq(n, a): b = np.where(a < 0, a[:, :1], a); d = zz(np.diff(np.r_[[[0] * 4], b], axis=0).astype(np.int64)); put(n, np.concatenate([planes(d[:, c]) for c in range(4)]))
putq('quads', sk); putq('quadsIn', oth); putq('quadsLac', lac)
# corner uvs: only face and head use them. Per vertex uv, plus exceptions where a vertex has two
uvq = np.round(vt[np.maximum(skt, 0)] / 2 * 65535).astype(np.int64); vu = np.zeros((14062, 2), np.int64); vu[sk[sk >= 0]] = uvq[sk >= 0]; bad = np.where((np.abs(vu[np.maximum(sk, 0)] - uvq).max(-1) > 0) & (sk >= 0))
r = zz(((np.diff(np.r_[[[0, 0]], vu], axis=0) + 32768) & 65535) - 32768); put('uv', np.concatenate([planes(r[:, 0]), planes(r[:, 1])])); put('uvxC', (bad[0] * 4 + bad[1]).astype('u4')); put('uvxV', uvq[bad].astype('u2')); print('uv exceptions', len(bad[0]), 'cage', NC, 'quads', len(sk))
# --- curves
names = []; occn = TR['on'].tolist(); tot = 0; mb = []; ms = []; mo = []
_e = np.concatenate([D['q'][slice(*ict.P['face'])][:, [i, (i + 1) % 4]] for i in range(4)]); _e = _e[(_e >= 0).all(1)]; _e = np.concatenate([_e, _e[:, ::-1]])
def LIPS(n, o):
    """a rolled or pressed lip is hidden only at the end of the movement; blended straight, its shade arrives too early and in blots"""
    if not n.startswith('mouth'): return o
    m = (np.abs(P[:, 0]) < 3) & (P[:, 1] < -1.6) & (P[:, 1] > -5.2) & (P[:, 2] > 8); m[9409:] = False; o = np.where(m, np.clip(o, -.7, .5), o)
    for _ in range(4): a = np.bincount(_e[:, 0], o[_e[:, 1]], len(o)) / np.maximum(np.bincount(_e[:, 0], minlength=len(o)), 1); o = np.where(m, .4 * o + .6 * a, o)
    return o
SK = ['cheekRaiser_L', 'cheekRaiser_R']
for n, d in M.items():
    d = d[old]; m = np.linalg.norm(d, axis=1); mx = np.abs(d).max(); step = float(np.clip(mx / 520, .0016, .0055)); mask = m > .004; I = np.where(mask[:, None], np.round(d / step), 0).astype(np.int64); r = zz(predict(I))[mask]
    put('m:' + n, np.concatenate([np.packbits(mask)] + [planes(r[:, c]) for c in range(3)])); e = dict(n=n, k=int(mask.sum()), s=round(step, 6)); 
    if n in occn:
        ol = np.zeros(len(P)); ol[:transfer.NV] = TR['o'][occn.index(n)]; ol = LIPS(n, ol)[old]; c = np.round(ol * 40).clip(-127, 127).astype(np.int64); c[~mask & (np.abs(c) < 4)] = 0; om = c != 0
        put('o:' + n, np.concatenate([np.packbits(om), (zz(predict(c[:, None]))[om][:, 0]).astype('u1')])); e['o'] = int(om.sum())
    names.append(e)
# --- light transfer, three colours, skin+gums+teeth
to = old[old < transfer.NV]; scl = .32; TQ = 80
for i, c in enumerate('RGB'):
    a = TR[c][to]; A = np.round(a / scl * TQ).clip(-127, 127).astype(np.int64)
    if i: A = A - prev
    full = np.zeros((NC, 16), np.int64); full[:len(to)] = A; r = zz(predict(full))[:len(to)]; put('t' + c, r.astype('u1').T); prev = np.round(a / scl * TQ).clip(-127, 127).astype(np.int64)
# --- paint masks per cage vertex: scalp distance, and inner/outer mouth
sd = np.full(14062, -127, np.int64); nh = 11248; sd[:nh] = np.round(transfer.SD * 20).clip(-127, 127); put('scalp', (sd + 128).astype('u1'))
S, me = strands.make(); T = np.array([[new[p[0]] for p in s] for s in S]); BW = np.array([[p[1][:2] for p in s] for s in S]); LI = np.array([[p[2] for p in s] for s in S])
put('sIdx', T.astype('u2')); put('sBary', np.round(BW * 255).astype('u1')); put('sLift', np.round(LI * 1000).astype('i1')); put('sMeta', np.stack([me[:, 0], me[:, 1] * 255, me[:, 2] * 255], 1).astype('u1'))
# lips: the pairs of cage vertices that lipGap reads
x = np.abs(P[:14062, 0] - .05) < .14; u = [i for i in rig.UP if x[i]]; l = [i for i in rig.LO if x[i]]; print('lip pair', len(u), len(l))
# the lip line across the mouth, eleven columns, for shading teeth and tongue: lowest of the upper lip, highest of the lower
def lipcol(ids, sgn): return [[int(i) for i in sorted((i for i in ids if abs(P[i, 0] - x0 - .05) < .16), key=lambda i: sgn * P[i, 1])[:3]] for x0 in np.linspace(-2.2, 2.2, 11)]
mouU, mouL = lipcol(rig.UP, 1), lipcol(rig.LO, -1); print('lip columns', [len(a) for a in mouU], [len(a) for a in mouL])
hdr = dict(v=1, cage=NC, ranges=counts, lo=lo.tolist(), st=st.tolist(), quads=len(sk), quadsIn=len(oth), quadsLac=len(lac), parts=dict(face=11248, mouth=13294, sockets=14062), morphs=names, transfer=dict(n=len(to), scale=scl / TQ), nStrand=len(S), nPt=5,
           eyes=[dict(c=c.tolist()) for c, _ in rig.EYES], eyeR=rig.ER, teethDY=round(rig.TD, 3), pivot=shape.PIVOT.tolist(), lipUp=[int(i) for i in u], lipLo=[int(i) for i in l], mouU=mouU, mouL=mouL, landmarks=P[D['lm']].round(3).tolist(), closeK=.76, blinkK=1.2, sec=sec)
h = json.dumps(hdr, separators=(',', ':')).encode(); h += b' ' * ((-len(h)) % 4); raw = np.array([len(h)], '<u4').tobytes() + h + b''.join(blob); g = gzip.compress(raw, 9); open(W + 'face.bin.gz', 'wb').write(g)
by = {}
for k, v in sizes.items(): by[k.split(':')[0]] = by.get(k.split(':')[0], 0) + v
print('raw', len(raw), 'gz', len(g), by)
