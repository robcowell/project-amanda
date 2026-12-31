"""Grow Amanda's hair on a head mesh and write web/assets/hair/.

    python3 tools/hair/build_hair.py [--seed 7]

Everything here is generated: no scans, no third-party grooms. The style is a
near-black layered bob from a soft centre parting: over the ears, fullest beside
the mouth, ragged ends between the jaw and the middle of the neck.
"""
import argparse, gzip, json, os, sys
import numpy as np
from numba import njit, prange
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import gaussian_filter, median_filter, map_coordinates
from scipy.spatial import cKDTree
from head import load_head

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.normpath(os.path.join(HERE, '..', '..'))
ss = lambda a, b, x: (lambda t: t*t*(3-2*t))(np.clip((x-a)/(b-a), 0, 1))
nrm = lambda v: v/np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)

ap = argparse.ArgumentParser()
ap.add_argument('--seed', type=int, default=7)
ap.add_argument('--out', default=os.path.join(WEB, 'assets', 'hair'))
A = ap.parse_args()
rng = np.random.default_rng(A.seed)
head = load_head()
P, N, C, T = head['pos'], head['nor'], np.array(head['centre']), head['tri']
CFG = head['cfg']
S = CFG['scale']

# ---------------------------------------------------------------- signed distance
LO = np.array([-14., -16., -16.]); H = .35; DIM = np.array([82, 100, 94])
gx = [LO[k]+H*np.arange(DIM[k]) for k in range(3)]
Gp = np.stack(np.meshgrid(*gx, indexing='ij'), -1).reshape(-1, 3)
tree = cKDTree(P)
dd, ii = tree.query(Gp, k=4, workers=-1)
sg = np.einsum('nkc,nkc->nk', Gp[:, None]-P[ii], N[ii]).mean(1)
sg = np.where((np.abs(Gp[:, 0]) > 7.2) & (Gp[:, 1] > -5) & (dd[:, 0] > .4), np.abs(sg), sg)      # beside an ear rim the nearest normals lie edge-on and give the wrong side; nothing out here is that deep inside
pl = np.where(np.abs(sg) > dd[:, 0]*.55, sg, np.sign(sg)*dd[:, 0])      # plane distance close in, point distance far out
SDF = gaussian_filter(np.where(dd[:, 0] < 1.2, pl, np.sign(sg)*dd[:, 0]).reshape(DIM), .5)
GR = np.stack(np.gradient(SDF, H), 0)
def at(F, p, mode='nearest'):
    q = ((p-LO)/H).reshape(-1, 3).T
    return map_coordinates(F, q, order=1, mode=mode).reshape(p.shape[:-1])
def sdf(p): return at(SDF, p)
def grad(p): return nrm(np.stack([at(GR[k], p) for k in range(3)], -1))

# ---------------------------------------------------------------- hairline
HP = np.array(CFG['hairline'], float)      # azimuth from the front (deg), height y
Yh = PchipInterpolator(HP[:, 0], HP[:, 1])
def azi(p): return np.degrees(np.arctan2(p[..., 0]-C[0], p[..., 2]-C[2]))
_a = np.linspace(-180, 180, 1441)
def surf(a, y):
    """point on the head at azimuth a and height y"""
    d = np.stack([np.sin(np.radians(a)), 0*a, np.cos(np.radians(a))], -1)
    lo, hi = np.full(len(a), .5), np.full(len(a), 13.5)
    o = np.stack([0*a+C[0], y, 0*a+C[2]], -1)
    # march in from outside
    t = np.full(len(a), 13.5)
    for _ in range(60): t -= np.clip(sdf(o+d*t[:, None]), -.3, .6)*.9
    return o+d*t[:, None]
def Yl(a):
    g = lambda c, w: np.exp(-((a-c)/w)**2)
    front = ss(75, 55, np.abs(a))
    return Yh(np.abs(a))+CFG['hairline_shift']*front-CFG['peak']*g(-2, 9)+CFG['recede']*(g(31, 10)+.8*g(-33, 11))+(.10*np.sin(a*.21+1)+.08*np.sin(a*.53)+.05*np.sin(a*1.1+2))
line = surf(_a, Yl(_a))
ltree = cKDTree(line)
def rootdist(p):
    """cm inside the hairline (negative on bare skin)"""
    d, _ = ltree.query(p)
    inside = p[..., 1] > Yl(azi(p))
    return np.where(inside, d, -d)

# ---------------------------------------------------------------- the cut: one smooth family of paths
# A path is named by side s, a (0 = the front edge beside her cheek, 1 = the middle of the back) and layer l (0 against the head, 1 outside).
# It leaves the parting, runs over the skull to the height of the skull centre, and hangs from there. Everything below is an evaluation of it,
# so neighbours never cross and the outline is set directly in centimetres.
B = CFG['bob']
dirv = lambda az, el: np.stack([np.sin(np.radians(az))*np.cos(np.radians(el)), np.sin(np.radians(el)), np.cos(np.radians(az))*np.cos(np.radians(el))], -1)
def slerp(a, b, t):
    w = np.arccos(np.clip((a*b).sum(-1), -1, 1))[..., None]; t = np.asarray(t)[..., None]
    return (np.sin((1-t)*w)*a+np.sin(t*w)*b)/np.maximum(np.sin(w), 1e-6)
def radius(d, lo=2.):
    """distance from the skull centre to the skin along unit vectors d, from outside in"""
    sh = d.shape; d = d.reshape(-1, 3); t = np.full(len(d), 16.)
    for _ in range(70): t = np.maximum(t-np.clip(sdf(C+d*t[:, None]), -.3, .7)*.9, lo); t = np.minimum(t, 16.)
    return t.reshape(sh[:-1])
_f = surf(np.array([B['part_az']]), Yl(np.array([B['part_az']]))+.25)[0]
DF, DK = nrm(_f-C), nrm(np.array(B['crown'], float)); MIDL = nrm(slerp(DF, DK, np.array(.5))+np.array([B['part_x'], 0, 0])/9)
def partdir(u):
    u = np.asarray(u, float); a = slerp(DF, MIDL, np.clip(u*2, 0, 1)); b = slerp(MIDL, DK, np.clip(u*2-1, 0, 1)); q = np.where((u < .5)[..., None], a, b)
    w = nrm(slerp(np.broadcast_to(DF, q.shape), np.broadcast_to(DK, q.shape), u)); m = ss(.2, .8, 1-np.abs(u-.5)*1.2)[..., None]
    return nrm(q*m+w*(1-m)+np.stack([.010*np.sin(u*17), 0*u, 0*u], -1))
PL = partdir(np.linspace(0, 1, 160)); PL = C+PL*radius(PL)[:, None]; ptree = cKDTree(PL)
def side(p):
    """signed cm from the parting, + = her left"""
    q = p.reshape(-1, 3); d, i = ptree.query(q); return (np.sign(q[:, 0]-PL[i, 0])*d).reshape(p.shape[:-1])

tab = lambda t: (lambda y, v: (lambda x: np.interp(x, y, v)))(*np.array(sorted(t)).T)
PHF, W_LONG, W_SHORT = tab(B['front_az']), tab(B['wide_long']), tab(B['wide_short'])
# skin by azimuth and height, and the inside of the hanging hair: lies on the skin, and falls in towards the neck no faster than hair does
_az = np.linspace(-180, 180, 181); _y = np.linspace(8, -13, 85)
def outermost(o, d, far):
    """distance along d to the outermost skin: a scan, because marching overshoots in the thin fold behind the ears and runs away"""
    r_ = np.arange(far, 1., -.08); out = np.full(d.shape[:-1], 1.); todo = np.ones(out.shape, bool)
    for q in r_:
        hit = todo & (sdf((o+d*q).reshape(-1, 3)).reshape(out.shape) < .02); out[hit] = q; todo &= ~hit
        if not todo.any(): break
    return out
_ga2, _gy2 = np.meshgrid(_az, _y); SK = median_filter(outermost(np.stack([0*_ga2+C[0], _gy2, 0*_ga2+C[2]], -1), dirv(_ga2, 0*_ga2), 13.4), 5, mode='nearest')
IN = SK+.26
for k in range(1, len(_y)): IN[k] = np.maximum(IN[k], IN[k-1]-B['fall']*(_y[k-1]-_y[k]))
IN = gaussian_filter(np.pad(IN, ((0, 0), (12, 12)), 'wrap'), (1.2, 2.0))[:, 12:-12]; IN = np.maximum(IN, SK+.16)
def look(F, az, y): return map_coordinates(F, [np.clip((8-y)/.25, 0, 84).ravel(), ((np.asarray(az)+180)/2).ravel()], order=1, mode='nearest').reshape(np.shape(y))
NT, NY = 26, 44; KP = NT+NY
def azim(a, y): f = PHF(y); return f+(180-f)*a
def path(s, a, l, short, yend, flick=0., wave=0., ph=0., turn=1.):
    """(n, KP, 3) points; a, l, wave ... are (n,) or (n, KP)"""
    full = lambda x: np.broadcast_to(np.asarray(x, float).reshape(-1, 1) if np.ndim(x) < 2 else x, (n, KP))
    n = max(np.size(x) if np.ndim(x) < 2 else len(x) for x in (s, a, l, short, yend, flick, wave, ph)); s, a, l, short, flick, wave, ph = map(full, (s, a, l, short, flick, wave, ph)); yend = np.broadcast_to(yend, n)
    a = np.clip(a, 0, 1); T = np.linspace(0, 1, NT); a_ = a[:, :NT]; ph5 = azim(a_, 5.)
    d0 = partdir(np.clip(a_/B['part_share'], 0, 1)); el = np.interp(a_, [0, .35, .6, 1], B['lift'])
    dm, d1 = dirv(s[:, :NT]*ph5*.97, el), dirv(s[:, :NT]*ph5, 0*el); t = T[None, :, None]
    d = nrm((1-t)**2*d0+2*t*(1-t)*dm+t**2*d1); R = radius(d)
    q = np.linspace(0, 1, NY+1)[1:]; y = 5.-(5.-yend[:, None])*q; yy = np.concatenate([np.full((n, 1), 5.), y], 1)
    al, ll, sl = (np.concatenate([x[:, NT-1:NT], x[:, NT:]], 1) for x in (a, l, short))
    az = s[:, :1]*azim(al, yy); drop = np.maximum(5-yy, 0); toend = yy-yend[:, None]
    inn = look(IN, az, yy); wide = W_LONG(yy)*(1-sl)+W_SHORT(yy)*sl-s[:, :1]*B['lean']*(1-ss(-3, -.5, yy)); w90 = look(IN, s[:, :1]*90+0*yy, yy)
    th = np.maximum(wide-w90, .35)*np.interp(al, [0, .10, .30, .55, 1], [.16, .55, 1, 1., .85]); rho = inn+ll*th
    fl = np.concatenate([flick[:, NT-1:NT], flick[:, NT:]], 1); rho = rho+fl*np.clip(1-toend/B['flick_len'], 0, 1)**2
    wv = np.concatenate([wave[:, NT-1:NT], wave[:, NT:]], 1); p_ = np.concatenate([ph[:, NT-1:NT], ph[:, NT:]], 1); g = ss(1., 7., drop)
    az = az+np.degrees(wv*g*np.sin(drop*.62+p_)/rho); rho = np.maximum(rho+.6*wv*g*np.cos(drop*.55+p_*1.7), look(SK, az, yy)+.14)
    hang = np.stack([C[0]+rho*np.sin(np.radians(az)), yy, C[2]+rho*np.cos(np.radians(az))], -1)
    h5 = (rho[:, 0]-R[:, -1])[:, None]; lt = l[:, :NT]; b = ss(.25, 1., T)[None]
    top = C+d*(R+(B['skin']+lt*B['volume']*(1+.10*cnoise(C+d*R[..., None], .8)[..., 0]))*(1-b)+h5*b)[..., None]
    return np.concatenate([top, hang[:, 1:]], 1)
# coherent noise used for waves, so neighbours move together
_k = rng.normal(size=(10, 3))*.42; _ph = rng.uniform(0, 6.28, (10, 3))
def cnoise(p, f=1.):
    q = np.einsum('...c,kc->...k', p*f, _k)
    return np.stack([np.sin(q+_ph[:, c]).sum(-1) for c in range(3)], -1)/3.2

# where on the family does a scalp point lie, and which way does hair run there
_ga = np.linspace(0, 1, 90); BASE = [path(np.full(90, sg), _ga, 0., 0., -4.) for sg in (-1., 1.)]
_gp = np.concatenate([g.reshape(-1, 3) for g in BASE]); _gt = np.concatenate([nrm(np.gradient(g, axis=1)).reshape(-1, 3) for g in BASE]); gtree = cKDTree(_gp)
def direction(p, n, s=0):
    d, i = gtree.query(p.reshape(-1, 3), k=4); w = 1/(d+.05); D = (_gt[i]*w[..., None]).sum(1).reshape(p.shape); return nrm(D-n*(D*n).sum(-1, keepdims=True))
def locate(p):
    """scalp points -> side, a, index along the path"""
    _, i = gtree.query(p); h = i//(90*KP); r = i % (90*KP); return np.where(h > 0, 1., -1.), _ga[r//KP]+rng.uniform(-.5, .5, len(p))/90, r % KP
def cut(g, k0, steps, length=None, root=None, rise=1.7, base=None, bias=1.):
    """keep the part of each path from sample k0 on (or `length` cm of it), lift it off the scalp gradually, and give it `steps` points"""
    out = []; K = np.arange(KP)
    for i in range(len(g)):
        k = np.linspace(k0[i], KP-1, 90); q = np.stack([np.interp(k, K, g[i, :, c]) for c in range(3)], 1); s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))]
        if length is not None: L = min(length[i], s[-1])
        else: L = s[-1]
        e = np.exp(-s/rise)[:, None]
        if root is not None: q = q+(root[i]-q[0])*np.exp(-s/2.4)[:, None]; q0 = root[i]
        if base is not None: b = np.stack([np.interp(k, K, base[i, :, c]) for c in range(3)], 1); q = q*(1-e)+(b if root is None else b+(root[i]-b[0])*np.exp(-s/2.4)[:, None])*e
        t = L*np.linspace(0, 1, steps)**bias; out.append(np.stack([np.interp(t, s, q[:, c]) for c in range(3)], 1))
    return np.array(out)
arc = lambda g: np.concatenate([np.zeros((len(g), 1)), np.cumsum(np.linalg.norm(np.diff(g, axis=1), axis=-1), 1)], 1)

# ---------------------------------------------------------------- roots on the scalp
tri = T; a, b, c = P[tri[:, 0]], P[tri[:, 1]], P[tri[:, 2]]
ar = np.linalg.norm(np.cross(b-a, c-a), axis=1)/2; cen = (a+b+c)/3; ctri = rootdist(cen); ear = head['ear'][tri].max(1) > 0
def roots(n, lo=0., hi=99., w=None):
    ok = (ctri > lo) & (ctri < hi) & ~ear & (sdf(cen) > -.5) & (cen[:, 1] > 5.2); q = ar*ok
    if w is not None: q = q*w(cen, ctri)
    k = rng.choice(len(tri), n, p=q/q.sum()); u = np.sqrt(rng.random(n)); v = rng.random(n)
    return a[k]*(1-u)[:, None]+b[k]*(u*(1-v))[:, None]+c[k]*(u*v)[:, None]

NS, RS = 18, B['points']; v = np.linspace(0, 1, NS); Cards = []; ribs = []
def rib(p, w, bright, flex):
    for i in range(len(p)): ribs.append((p[i], w if np.isscalar(w) else w[i], bright if np.isscalar(bright) else bright[i], flex if np.isscalar(flex) else flex[i]))

# 1) the dark mass underneath: continuous sheets, frayed at the front edge and along the bottom
SH, SHF = [], []; m = CFG['shell_lines']
for l_, y0, y1 in B['sheets']:
    for sg in (-1., 1.):
        al = np.linspace(0, 1, m); ye = y0+y1*np.interp(al*17, np.arange(18), rng.uniform(-1, 1, 18)); g = path(np.full(m, sg), al, l_, 0., ye, flick=.15, wave=.10, ph=al*9)
        g = cut(g, np.full(m, .0), 34, base=path(np.full(m, sg), al, 0., 0., ye), rise=1.2); g = g+grad(g)*np.maximum(.10-sdf(g), 0)[..., None]
        s = arc(g); fr = np.linalg.norm(g-g[:1], axis=-1); SH.append(g); SHF.append(np.minimum.reduce([(s-B['sheet_inset'])*1.1, (s[:, -1:]-s)*.62, fr*1.6-.10]))

# 2) locks. The cut falls into sections: hair in one section shares its length, flick and wave and draws together towards the ends
SEC = {}
for sg in (-1., 1.):
    for sh, n in ((0, B['sections'][0]), (1, B['sections'][1])):
        ce = (np.arange(n)+.5+rng.uniform(-.3, .3, n))/n; ce = ce**1.25; lo, hi = B['ends_short'] if sh else B['ends_long']
        ye = lo+(hi-lo)*((np.arange(n)*.618+rng.random()) % 1)           # neighbours never the same length
        if not sh: ye = ye-B['back_longer']*ss(.3, .8, ce); ye = np.where(ce < .09, B['ends_front'], ye)
        fl = np.where(rng.random(n) < B['inward'], -.35, rng.uniform(.6, 1.2, n))*B['flick']*np.interp(ce, [0, .06, .2], [.2, .7, 1])
        SEC[sg, sh] = dict(a=ce, yend=ye, flick=fl, ph=rng.uniform(0, 6.28, n), wave=rng.uniform(.12, .30, n)*B['wave'])
QK = np.linspace(0, 1, KP)[None]
def clumps(n, share_short, lmin, lmax, front=1.0):
    aa = ((np.arange(n)+rng.random(n))/n)**front; rng.shuffle(aa); sh = (rng.random(n) < share_short).astype(int); l = rng.uniform(lmin, lmax, n); l = np.where(sh > 0, np.maximum(l, .80), l); sd = np.where(np.arange(n) % 2 == 0, 1., -1.)
    out = dict(s=sd, a=np.zeros((n, KP)), l=l, short=sh.astype(float), yend=np.zeros(n), flick=np.zeros(n), wave=np.zeros(n), ph=np.zeros(n))
    for i in range(n):
        S_ = SEC[sd[i], sh[i]]; k = np.argmin(np.abs(S_['a']-aa[i]+rng.normal(0, .02))); g = B['gather']*rng.uniform(.6, 1.2)
        out['a'][i] = aa[i]+(S_['a'][k]-aa[i])*g*ss(.50, 1, QK[0])
        out['yend'][i] = S_['yend'][k]+rng.normal(0, .30)+rng.exponential(.8)*(rng.random() < .35); out['flick'][i] = S_['flick'][k]*rng.uniform(.6, 1.25); out['ph'][i] = S_['ph'][k]+rng.normal(0, .3); out['wave'][i] = S_['wave'][k]*rng.uniform(.8, 1.2)
    return out
def draw(cl, k0, steps, length=None, rise=1.7, bias=1.):
    g = path(**cl); b0 = path(cl['s'], cl['a'], 0., cl['short'], cl['yend']); return cut(g, k0, steps, length, base=b0, rise=rise, bias=bias)
ALL = []
for n, sh, l0, l1, fr, wd, strips, tau in B['locks']:
    cl = clumps(n, sh, l0, l1, fr); k0 = rng.beta(1.0, 2.2, n)*tau*NT; g = draw(cl, k0, NS, rise=1.1, bias=.85); s = arc(g); w = wd*rng.uniform(.75, 1.25, n)*np.interp(cl['a'][:, 0], [0, .08, .2], [.55, .8, 1]); ALL.append(cl)
    e = sdf(g); g = g+grad(g)*np.maximum(.16-e, 0)[..., None]
    for i in range(n):
        prof = (.30+.70*ss(0, .35, v))*(1-.50*ss(.70, 1, v)); Cards.append(dict(p=g[i], w=w[i]*prof, strip=int(rng.choice(strips)), twist=rng.uniform(-.28, .28), bright=rng.random(), flex=0., fade=s[i]*2.2-.05))
CL = {k: np.concatenate([c[k] for c in ALL]) for k in ALL[0]}

# 3) single strands
def follow(n, spread, tau, width, bright, flex=0., lift=0., pick=None, length=None, tail=None, loose=0., stray=0.):
    """strands that belong to a lock: apart in the middle, gathered at the end, each with an end of its own"""
    p = np.ones(len(CL['a'])) if pick is None else pick(CL); j = rng.choice(len(p), n, p=p/p.sum()); q = np.linspace(0, 1, KP)[None]
    gather = 1-.55*ss(.55, .95, q); da = rng.normal(0, 1, n)[:, None]*spread[0]*gather; dl = rng.normal(0, 1, n)[:, None]*spread[1]*gather
    cl = dict(s=CL['s'][j], a=np.abs(CL['a'][j]+da), l=np.clip(CL['l'][j][:, None]+dl+lift, 0, 1.6), short=CL['short'][j], yend=CL['yend'][j]+rng.normal(0, .55, n)+rng.exponential(.5, n)*(rng.random(n) < .5),
              flick=CL['flick'][j]*rng.uniform(.6, 1.35, n), wave=CL['wave'][j]*rng.uniform(.8, 1.3, n), ph=CL['ph'][j]+rng.normal(0, .35, n))
    g = path(**cl); b0 = path(cl['s'], cl['a'], 0., cl['short'], cl['yend'])
    if tail is not None: k0 = np.full(n, 0.); full_ = arc(g)[:, -1]; ar_ = arc(g); Lt = rng.uniform(*tail, n); k0 = np.array([np.interp(max(full_[i]-Lt[i], 0), ar_[i], np.arange(KP)) for i in range(n)]); b0 = None
    else: k0 = rng.beta(1., 2., n)*tau*NT
    out = cut(g, k0, RS, None if length is None else rng.uniform(*length, n), base=b0, rise=1.5, bias=.92)
    if loose or stray:
        t = np.linspace(0, 1, RS)[None, :, None]; m_ = grad(out[:, RS//2]); w_ = nrm(m_*.8+rng.normal(size=(n, 3))*.7); f1 = rng.uniform(.6, 1.6, (n, 1)); p1 = rng.uniform(0, 6.28, (n, 3))
        out = out+loose*rng.gamma(1.5, .5, n)[:, None, None]*np.sin(t*6.28*f1[..., None]*.8+p1[:, None])*ss(.05, .5, t)*.35+w_[:, None]*(stray*rng.gamma(1.3, .5, n))[:, None, None]*ss(.25, 1, t)
    rib(out, width*rng.uniform(.7, 1.3, n), rng.uniform(*bright, n), flex); return out
N_ = B['strands']; frontal = lambda c: np.interp(c['a'][:, 0], [0, .45, .62, 1], [1.6, 1.0, .35, .12])*(.35+c['l'])
follow(N_['body'], (.030, .12), .75, .0078, (.05, 1.), pick=frontal, lift=.05)
follow(N_['edge'], (.012, .22), .5, .0070, (.1, 1.), pick=lambda c: (c['a'][:, 0] < .11)*1.+1e-6, loose=.12)
follow(N_['ends'], (.030, .16), 1, .0074, (.05, 1.), pick=frontal, tail=(5, 11), loose=.18, lift=.05)
follow(N_['wisps'], (.05, .22), 1, .0062, (.2, 1.), pick=frontal, tail=(6, 12), loose=.45, stray=.35, lift=.12)
follow(N_['fly'], (.06, .10), .7, .0045, (.3, 1.), length=(6, 16), loose=.30, stray=.75, lift=.22, flex=.25, pick=lambda c: np.interp(c['a'][:, 0], [0, .15, .6, 1], [.2, 1, 1, .4])*(c['l'] > .5)+1e-6)

def rooted(r, l, width, length, bright, loose=.1, rise=1.6, flex=0., stray=0., cross=False):
    """strands from given scalp points along the family"""
    n = len(r); s, a_, k = locate(r); l = np.clip(l+rng.normal(0, .12, n), .03, 1.3)
    if cross: s = np.where(rng.random(n) < .5, -s, s)      # some fall to the other side of the parting
    cl = dict(s=s, a=np.clip(a_, 0, 1), l=l, short=np.zeros(n), yend=rng.uniform(-7, -4, n), flick=np.zeros(n), wave=np.full(n, .12), ph=rng.uniform(0, 6.28, n)); g = path(**cl); b0 = path(cl['s'], cl['a'], 0., 0., cl['yend'])
    out = cut(g, k.astype(float), RS, rng.uniform(*length, n), root=r+grad(r)*.01, base=b0, rise=rise); t = np.linspace(0, 1, RS)[None, :, None]
    out = out+loose*np.sin(t*rng.uniform(3, 9, (n, 1, 1))+rng.uniform(0, 6.28, (n, 1, 3)))*ss(.05, .6, t)+(stray*rng.gamma(1.3, .5, n))[:, None, None]*nrm(grad(out[:, RS//2])+rng.normal(size=(n, 3))*.6)[:, None]*ss(.2, 1, t)
    rib(out, width*rng.uniform(.7, 1.3, n), rng.uniform(*bright, n), flex)
hair_front = lambda c, h: ss(-3, 4, c[:, 2])
rooted(roots(N_['hairline'], .0, 2.4, lambda c, h: ss(-.1, .9, h+.35*cnoise(c, 3.1)[:, 0])*ss(2.6, 1.3, h)*hair_front(c, h)), .55, .0066, (6, 17), (.1, 1.), rise=2.2)
rooted(roots(N_['hairedge'], -.15, .8, lambda c, h: hair_front(c, h)*(.4+ss(-.4, .5, cnoise(c, 4.)[:, 1]))), .35, .0050, (4, 12), (.2, 1.), rise=2.6, loose=.16)
rooted(roots(N_['part'], .1, 99, lambda c, h: np.exp(-(np.abs(side(c))/.45)**2)), .95, .0066, (6, 18), (.1, 1.), rise=1.3)
rooted(roots(N_['cross'], .1, 99, lambda c, h: np.exp(-(np.abs(side(c))/.22)**2)), .9, .0050, (3, 9), (.2, 1.), rise=1., cross=True)
rooted(roots(N_['crown'], .3, 99, lambda c, h: (c[:, 1] > 9.6)*(np.abs(c[:, 2]) < 4.5)), 1.05, .0066, (5, 12), (.2, 1.), loose=.12, stray=.10, rise=1.2)
def babies(n):
    """fine short hairs along the hairline: grow with the flow, lift, then curl their own way"""
    r = roots(n, -.5, .45, w=lambda c, h: np.exp(-((h-.02)/.28)**2)*(ss(-1, 3, c[:, 2])+.1)); nn = grad(r); D = direction(r, nn); b_ = np.cross(nn, D); ang = rng.normal(0, .5, n); L = np.clip(rng.gamma(3., .5, n), .5, 3.6)
    D = nrm(D*np.cos(ang)[:, None]+b_*np.sin(ang)[:, None]+np.array([0, .35, 0])*(r[:, 2:3] > 6)); cur = rng.normal(0, .4, n); g = []; p = r.copy(); d = nrm(D+nn*rng.uniform(.05, .4, n)[:, None]); st = L/(RS-1)
    for i in range(RS):
        g.append(p.copy()); m_ = grad(p); fl = direction(p, m_); d = nrm(d+np.cross(m_, d)*(cur*st)[:, None]+fl*(.35*st)[:, None]-m_*(.30*st*ss(.1, .5, sdf(p)))[:, None]+np.array([0, -.10, 0])*st[:, None])
        p = p+d*st[:, None]; e = sdf(p); p = p+m_*np.maximum(.03-e, 0)[:, None]
    rib(np.stack(g, 1), rng.uniform(.0030, .0050, n), rng.uniform(.35, 1, n), .0)
babies(N_['baby'])

# ---------------------------------------------------------------- turn cards into grids
def frame(p):
    t = nrm(np.gradient(p, axis=0)); n = grad(p); n = nrm(n-t*(n*t).sum(-1, keepdims=True))
    return t, n, np.cross(n, t)
V = {k: [] for k in ('p', 'n', 't', 'uv', 'ex', 'bias')}; I = []; order = []; base = 0
NSTRIP = 8
def emit(p, n, t, uv, fade, flex, bright, rows, cols, rank):
    global base
    V['p'].append(p.reshape(-1, 3)); V['n'].append(n.reshape(-1, 3)); V['t'].append(t.reshape(-1, 3)); V['uv'].append(uv.reshape(-1, 2))
    V['ex'].append(np.stack([fade.ravel(), flex.ravel(), bright.ravel()], 1))
    q = base+np.arange(rows*cols).reshape(rows, cols)
    f = np.stack([q[:-1, :-1], q[1:, :-1], q[:-1, 1:], q[:-1, 1:], q[1:, :-1], q[1:, 1:]], -1).reshape(-1, 3)
    I.append(f); order.append(np.full(len(f), rank)); base += rows*cols
Cards.sort(key=lambda c: -sdf(c['p']).mean()); CB2 = []
for cd in Cards:
    p = cd['p']; t, n, b = frame(p); R = len(p); tw = cd['twist']*np.linspace(.3, 1, R)[:, None]
    b2 = b*np.cos(tw)+n*np.sin(tw); n2 = np.cross(t, b2)
    col = np.array([-1, 0, 1.]); w = cd['w'][:, None]/2; CB2.append(b2*w)
    q = p[:, None]+b2[:, None]*(col[None]*w)[..., None]-n2[:, None]*((np.abs(col)[None])*w*.16)[..., None]
    nn = nrm(n2[:, None]+b2[:, None]*(col[None]*.55)[..., None])
    inset = .012; u = (cd['strip']+inset+(col*.5+.5)*(1-2*inset))/NSTRIP
    s = np.linspace(.004, .996, R)
    uv = np.stack([np.broadcast_to(u, (R, 3)), np.broadcast_to(s[:, None], (R, 3))], -1)
    fd = np.broadcast_to(cd['fade'][:, None], (R, 3)); fx = np.broadcast_to((cd['flex']*s**1.3)[:, None], (R, 3)); br = np.full((R, 3), cd['bright'])
    emit(q, nn, np.broadcast_to(t[:, None], q.shape), uv, fd, fx, br, R, 3, -sdf(p).mean())
cell = CFG['shell_cell']
for g, fd in zip(SH, SHF):
    m, R = g.shape[:2]; n = grad(g); t = nrm(np.gradient(g, axis=1))
    s = np.linspace(0, 1, R)
    for c0 in range(0, m-1, cell):
        k = min(cell, m-1-c0); sel = np.arange(c0, c0+k+1); fr_ = np.linspace(0, 1, k+1)
        if (c0//cell) % 2: fr_ = 1-fr_
        st = (c0//cell//2) % 2
        u = (st+.012+fr_*.976)/NSTRIP
        q = g[sel].transpose(1, 0, 2); 
        uv = np.stack([np.broadcast_to(u, (R, k+1)), np.broadcast_to(.10+.80*s[:, None], (R, k+1))], -1)
        emit(q, n[sel].transpose(1, 0, 2), t[sel].transpose(1, 0, 2), uv, fd[sel].T, np.zeros((R, k+1)), np.full((R, k+1), .5), R, k+1, 99.)
V = {k: np.concatenate(x) if x else None for k, x in V.items()}
I = np.concatenate(I)
RP = np.stack([r[0] for r in ribs])
for _ in range(4): RP[:, 1:-1] = RP[:, 1:-1]*.5+.25*(RP[:, :-2]+RP[:, 2:])
RP = RP+grad(RP)*np.maximum(.03-sdf(RP), 0)[..., None]
kp = rng.permutation(len(ribs)); ribs = [ribs[i] for i in kp]; RP = RP[kp]; Rw, Rb, Rf = (np.array([r[k] for r in ribs]) for k in (1, 2, 3))      # shuffled: drawing a prefix is a fair thinning
print('cards', len(Cards), 'card verts', len(V['p']), 'tris', len(I), '| ribbons', len(RP), 'tris', len(RP)*(RS-1)*2)

# ---------------------------------------------------------------- occlusion from a density volume
DN = np.zeros(DIM, np.float32)
@njit(cache=True)
def splat(D, q, w):
    for k in range(len(q)):
        x, y, z = q[k]; i, j, l = int(x), int(y), int(z)
        if i < 0 or j < 0 or l < 0 or i >= D.shape[0]-1 or j >= D.shape[1]-1 or l >= D.shape[2]-1: continue
        a, b, c = x-i, y-j, z-l
        for u in range(2):
            for v in range(2):
                for s in range(2): D[i+u, j+v, l+s] += w[k]*(a if u else 1-a)*(b if v else 1-b)*(c if s else 1-c)
tp = V['p'][I]; ta = np.linalg.norm(np.cross(tp[:, 1]-tp[:, 0], tp[:, 2]-tp[:, 0]), axis=1)/2
ta = ta*(V['ex'][I][:, :, 0].mean(1) > .1)*(1-.5*(V['uv'][I][:, 0, 0]*NSTRIP > 4))
for _ in range(8):
    r1, r2 = np.sqrt(rng.random(len(I))), rng.random(len(I))
    q = tp[:, 0]*(1-r1)[:, None]+tp[:, 1]*(r1*(1-r2))[:, None]+tp[:, 2]*(r1*r2)[:, None]
    splat(DN, (q-LO)/H, ta/8/H**2)
splat(DN, ((RP.reshape(-1, 3))-LO)/H, np.full(RP.shape[0]*RS, .010))
@njit(parallel=True, cache=True)
def march(D, S, q, n, dirs, wt, reach, k, start):
    """mean transmittance over dirs above the surface; q in grid units"""
    out = np.zeros(len(q))
    for m in prange(len(q)):
        acc = 0.; tot = 0.
        for d in range(len(dirs)):
            c = dirs[d, 0]*n[m, 0]+dirs[d, 1]*n[m, 1]+dirs[d, 2]*n[m, 2]
            w = wt[d]*max(c+.35, 0.) if len(dirs) > 1 else 1.
            if w <= 0: continue
            tr = 1.; s = start
            while s < reach:
                x = q[m, 0]+dirs[d, 0]*s; y = q[m, 1]+dirs[d, 1]*s; z = q[m, 2]+dirs[d, 2]*s
                i, j, l = int(x), int(y), int(z)
                if i < 0 or j < 0 or l < 0 or i >= D.shape[0]-1 or j >= D.shape[1]-1 or l >= D.shape[2]-1: break
                a, b, c2 = x-i, y-j, z-l; v = 0.; f = 0.
                for u in range(2):
                    for g in range(2):
                        for e in range(2):
                            ww = (a if u else 1-a)*(b if g else 1-b)*(c2 if e else 1-c2); v += ww*D[i+u, j+g, l+e]; f += ww*S[i+u, j+g, l+e]
                tr *= np.exp(-k*v)
                if f < -.12: tr *= .35
                if tr < .01: break
                s += .75
            acc += w*tr; tot += w
        out[m] = acc/max(tot, 1e-6)
    return out
K = 48; i_ = np.arange(K)+.5; zz = 1-2*i_/K; ph_ = i_*2.39996; dirs = np.stack([np.sqrt(1-zz**2)*np.cos(ph_), zz, np.sqrt(1-zz**2)*np.sin(ph_)], 1)
wt = .55+.45*dirs[:, 1]+.35*dirs[:, 2]; wt = np.maximum(wt, .05)
key = nrm(np.array(CFG['key'], float)); r_ = rng.normal(size=(12, 3))*.16; kd = nrm(key+r_)
def bake(p, n, start=.9, k1=.55, k2=.62):
    q = (p-LO)/H; ao = march(DN, SDF, q, n, dirs, wt, 16., k1, start)
    ks = np.mean([march(DN, SDF, q, n, d[None], np.ones(1), 26., k2, start) for d in kd], 0)
    return ao, ks
cao, cks = bake(V['p']+V['n']*.12, V['n'])
rn = grad(RP.reshape(-1, 3)); rao, rks = bake(RP.reshape(-1, 3)+rn*.12, rn)
print('ao card', np.percentile(cao, [5, 50, 95]).round(2), 'key', np.percentile(cks, [5, 50, 95]).round(2))

# skin occlusion: what the hair takes from the face, seen from the skull centre (longitude/latitude)
sk = np.nonzero((~head['inner']))[0]
sq = P[sk]+N[sk]*.05; q = (sq-LO)/H
Z = np.full(DIM, 9., np.float32)     # the head itself is the face shader's business
sao = march(DN, Z, q, N[sk], dirs, np.ones(K), 16., .55, .3); 
sks = np.mean([march(DN, Z, q, N[sk], d[None], np.ones(1), 30., .62, .3) for d in kd], 0)
MW, MH = 192, 128; d = nrm(P[sk]-C); 
lon, lat = np.meshgrid((np.arange(MW)+.5)/MW*2*np.pi-np.pi, (np.arange(MH)+.5)/MH*np.pi-np.pi/2)
gd_ = np.stack([np.cos(lat)*np.sin(lon), np.sin(lat), np.cos(lat)*np.cos(lon)], -1).reshape(-1, 3)
dk, ik = cKDTree(d).query(gd_, k=12); wk = np.exp(-(dk/.03)**2)+1e-9; wk /= wk.sum(1, keepdims=True)
om = np.stack([(sao[ik]*wk).sum(1), (sks[ik]*wk).sum(1), (median_filter(outermost(C, gd_.reshape(-1, 3), 15.9).reshape(MH, MW), 3, mode='nearest').reshape(-1)-4)/14], 1).reshape(MH, MW, 3)      # blue: how far out the skin is, (cm-4)/14, so moving hair can stay off it
om[..., :2] = gaussian_filter(om[..., :2], (1.0, 1.0, 0), mode=('nearest', 'wrap', 'nearest'))

# ---------------------------------------------------------------- scalp cap from the head's own triangles
hv = rootdist(P); ok = (hv[T] > -.5).all(1) & (head['ear'][T].max(1) == 0) & (~head['inner'][T].any(1)) & (N[T][:, :, 1].mean(1) > -.75)
CT = T[ok]; cu = np.unique(CT); re = np.full(len(P), -1); re[cu] = np.arange(len(cu)); CT = re[CT]; CP = P[cu]+N[cu]*.012
# the skin mesh is far denser than a tint needs: cluster to a coarser grid
CG = .55
kq = np.round(CP/CG).astype(int); _, inv = np.unique(kq, axis=0, return_inverse=True); inv = inv.ravel(); nc = inv.max()+1
cnt = np.bincount(inv, minlength=nc)[:, None]; CP2 = np.stack([np.bincount(inv, CP[:, c], nc) for c in range(3)], 1)/cnt
CN2 = nrm(np.stack([np.bincount(inv, N[cu][:, c], nc) for c in range(3)], 1)); CP2 = CP2+CN2*(.06-sdf(CP2))[:, None].clip(0, .3)
CT2 = inv[CT]; CT2 = CT2[(CT2[:, 0] != CT2[:, 1]) & (CT2[:, 1] != CT2[:, 2]) & (CT2[:, 0] != CT2[:, 2])]; CT2 = np.unique(np.sort(CT2, 1), axis=0)
nv_ = np.cross(CP2[CT2[:, 1]]-CP2[CT2[:, 0]], CP2[CT2[:, 2]]-CP2[CT2[:, 0]]); fl = (nv_*CN2[CT2[:, 0]]).sum(1) < 0; CT2[fl] = CT2[fl][:, ::-1]
ch = rootdist(CP2); cp = np.exp(-(np.abs(side(CP2))/.12)**2)*.8
print('cap', len(CP2), len(CT2))

# ---------------------------------------------------------------- pack
q16 = lambda x: np.clip(np.round((x-LO)/40*65535), 0, 65535).astype('<u2')
i8 = lambda x: np.clip(np.round(x*127), -127, 127).astype('i1'); u8 = lambda x: np.clip(np.round(x*255), 0, 255).astype('u1')
blob = bytearray(); meta = dict(version=1, seed=A.seed, origin=LO.tolist(), extent=40., centre=C.tolist(), key=key.tolist(), strips=NSTRIP, ribPoints=RS, head=head['name'], views={})
def put(name, a):
    while len(blob) % 4: blob.append(0)
    meta['views'][name] = [len(blob), int(a.size), a.dtype.str[-2:]]; blob.extend(a.tobytes())
nc3 = len(Cards)*NS*3; mid = V['p'][:nc3].reshape(-1, 3, 3)[:, 1]; fd8 = np.clip((V['ex'][:, 0]+.5)/3., 0, 1)
meta.update(cards=len(Cards), cardRows=NS, sideScale=1.6, shell=[len(SH), CFG['shell_lines'], SH[0].shape[1], cell])
put('cMid', q16(mid)); put('cSide', i8(np.concatenate(CB2)/1.6))
put('cEx', u8(np.concatenate([cao[:nc3].reshape(-1, 3), cks[:nc3].reshape(-1, 3), fd8[:nc3].reshape(-1, 3)[:, 1:2]], 1)))
put('cInfo', np.stack([[c['strip'] for c in Cards], np.round([c['bright']*255 for c in Cards]), np.round([c['flex']*255 for c in Cards])], 1).astype('u1'))
# the shell is a plain grid; take each line once and let the loader cut it into cells
sm = np.stack([g for g in SH]).reshape(-1, 3); st_ = cKDTree(V['p'][nc3:]); _, si = st_.query(sm); si = si+nc3
put('sPos', q16(sm)); put('sEx', u8(np.stack([cao[si], cks[si], fd8[si]], 1)))
put('rPos', q16(RP)); put('rEx', u8(np.stack([rao, rks], 1))); put('rInfo', u8(np.stack([Rw/.02, Rb, Rf, rng.random(len(RP))], 1)))
put('kPos', q16(CP2)); put('kNor', i8(np.concatenate([CN2, 0*CN2[:, :1]], 1))); put('kEx', u8(np.stack([np.clip((ch+.5)/3, 0, 1), cp], 1))); put('kIdx', CT2.astype('<u2').ravel())
os.makedirs(A.out, exist_ok=True)
hdr = json.dumps(meta, separators=(',', ':')).encode(); hdr += b' '*(-len(hdr) % 4)
raw = b'AHR1'+np.uint32(len(hdr)).tobytes()+hdr+bytes(blob)
open(os.path.join(A.out, 'hair.bin'), 'wb').write(raw)
from PIL import Image
Image.fromarray(u8(om)[::-1]).save(os.path.join(A.out, 'skin-occlusion.png'), optimize=True)
print('hair.bin', len(raw), 'gz', len(gzip.compress(raw, 9)), 'occl', os.path.getsize(os.path.join(A.out, 'skin-occlusion.png')))
# audit
aud = dict(minCardDepth=float(sdf(V['p'])[V['ex'][:, 0] > .3].min()), minRibbonDepth=float(sdf(RP).min()), cards=len(Cards), ribbons=len(RP), cardTris=int((fd8[I] > .117).any(1).sum()), capTris=len(CT2), ribbonTris=len(RP)*(RS-1)*2)
print(aud)
# head mesh for the harness (work/ is not committed)
os.makedirs(os.path.join(WEB, 'work', 'hair'), exist_ok=True)
open(os.path.join(WEB, 'work', 'hair', 'head.bin'), 'wb').write(P.astype('<f4').tobytes()+T.astype('<u4').tobytes()); json.dump(dict(n=len(P), t=len(T)), open(os.path.join(WEB, 'work', 'hair', 'head.json'), 'w'))
