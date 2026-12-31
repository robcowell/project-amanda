"""Grow Amanda's hair on a head mesh and write web/assets/hair/.

    python3 tools/hair/build_hair.py [--seed 7]

Everything here is generated: no scans, no third-party grooms. The style is a
soft low knot with an off-centre parting and loose strands at the temples.
Hair follows field lines on the skull that leave the parting and run into the
knot, which is what stops neighbouring locks from passing through each other.
"""
import argparse, gzip, json, os, sys
import numpy as np
from numba import njit, prange
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import gaussian_filter, map_coordinates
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

# ---------------------------------------------------------------- flow: parting -> knot
SINK = nrm(np.array(CFG['knot_dir'], float))
E1 = nrm(np.cross([0, 1., 0], SINK)); E2 = np.cross(SINK, E1)
def ster(d):
    k = 1-d@SINK
    return (d@E1+1j*(d@E2))/np.maximum(k, 1e-4)
pf, pb = np.array(CFG['part_front'], float), np.array(CFG['part_back'], float)
z1, z2 = ster(nrm(pf-C)[None])[0], ster(nrm(pb-C)[None])[0]
def unster(z):
    r2 = np.abs(z)**2
    return (2*z.real[..., None]*E1+2*z.imag[..., None]*E2+(r2-1)[..., None]*SINK)/(r2+1)[..., None]
def flow(p):
    d = nrm(p-C); z = (2*ster(d.reshape(-1, 3))-z1-z2)/(z1-z2)
    dz = np.sqrt(z-1)*np.sqrt(z+1)
    zz = z+dz*1e-3/np.maximum(np.abs(dz), 1e-6)
    d2 = unster((zz*(z1-z2)+z1+z2)/2)
    return nrm(d2-d.reshape(-1, 3)).reshape(p.shape)
def side(p):
    """signed cm from the parting, + = her left; measured in the flow's own plane so it matches where hair starts"""
    q = ster(nrm(p-C).reshape(-1, 3)); z = (2*q-z1-z2)/(z1-z2); g = np.abs(z1-z2)/2*2/(1+np.abs(q)**2)*9.6
    over = np.maximum(np.abs(z.real)-1, 0)
    return (LEFT*np.sign(z.imag)*np.hypot(z.imag, over)*g).reshape(p.shape[:-1])
LEFT = 1.
LEFT = np.sign(side(C+np.array([[4., 8., 3.]]))[0])

# coherent noise used for waves, so neighbours move together
_k = rng.normal(size=(10, 3))*.42; _ph = rng.uniform(0, 6.28, (10, 3))
def cnoise(p, f=1.):
    a = np.einsum('...c,kc->...k', p*f, _k)
    return np.stack([np.sin(a+_ph[:, c]).sum(-1) for c in range(3)], -1)/3.2

def direction(p, n, s):
    D = flow(p)
    # the front is brushed back as well as across, more so near the forehead
    front = ss(3.5, 9.5, p[..., 2])*ss(8.5, 11.5, p[..., 1])
    D = D+np.array([0, .25, -1.])*(CFG['brush_back']*front)[..., None]
    # the under-layer starts below the hairline; its first lines must climb, not run down the face
    D = D+np.array([0, 1.3, 0])*(ss(10.9, 9.2, p[..., 1])*ss(7.0, 8.2, p[..., 2]))[..., None]
    # sides sag a little before they turn back over the ears
    sag = ss(5.5, 8., np.abs(p[..., 0]))*ss(5.5, 7.5, p[..., 1])*ss(-6, 0, p[..., 2])
    D = D+np.array([0, -1., 0])*(CFG['sag']*sag)[..., None]
    over = ss(6.0, 6.9, np.abs(p[..., 0]))*ss(7.0, 4.0, p[..., 1])*ss(-1.5, .5, p[..., 1])*ss(-3.6, -2.2, p[..., 2])*ss(5.5, 3.5, p[..., 2])
    D = D+np.array([0, CFG['ear_lift'], 0])*over[..., None]             # and pass over the ear, not across it
    D = D-n*(D*n).sum(-1, keepdims=True)
    return nrm(D)

def volume(p, r0, layer):
    """height above the scalp the hair wants to sit at"""
    top = ss(6., 13.5, p[..., 1]); sd = np.abs(side(p))
    v = CFG['volume']*(.50+.50*top)*(CFG['part_dip']+(1-CFG['part_dip'])*ss(.0, 3.0, sd+np.clip(1-p[..., 2], 0, 9)*.55))
    # irregular outline: a head of hair is never one smooth curve
    v = v*(1+.20*cnoise(p, .9)[..., 0]+.10*cnoise(p, 2.3)[..., 1])
    v = v*(1-.45*ss(-4.5, -8.5, p[..., 2]))
    layer = layer*(1-.55*ss(12.2, 13.4, p[..., 1])*ss(2.0, -.5, p[..., 2])) # hair starts here, so there is nothing for it to lie on yet
    return .05+v*(.42+.58*layer)

def grow(root, layer, length, steps, wander=None, rise=1.8, freq=1., free=None, keep=None):
    """integrate strands from roots along the flow; returns (n,steps,3)"""
    n = len(root); p = root.copy(); out = [p.copy()]; h0 = np.maximum(sdf(p), .02)
    st = length/(steps-1); s = np.zeros(n); sub = 3
    w = np.zeros((n, 3)) if wander is None else wander
    for i in range(1, steps):
        for _ in range(sub):
            nn = grad(p); D = direction(p, nn, s)
            b = np.cross(nn, D)
            wob = cnoise(p*1.0+w*6, .55*freq)[:, 0]*.30+w[:, 0]*np.sin(s*(.35+.25*w[:, 1])*freq+w[:, 2]*6)
            D = nrm(D+b*wob[:, None])
            stop = 1-ss(CFG['stop_near'], CFG['stop_near']*.4, np.linalg.norm(p-KNOT, axis=1)) if KNOT is not None else 1
            p = p+D*(st/sub*np.maximum(stop, .04))[:, None]; s = s+st/sub
            nn = grad(p); want = h0+(volume(p, None, layer)-h0)*(1-np.exp(-s/rise))
            if free is not None: want = want+free*ss(.5, 5, s)
            p = p+nn*(want-sdf(p))[:, None]*.8
        out.append(p.copy())
    return np.stack(out, 1)
gd = SINK; t = 9.
for _ in range(40): t -= sdf((C+gd*t)[None])[0]*.9
KNOT = C+gd*(t+CFG['knot_r']*.40)
print('knot at', KNOT.round(2))

# ---------------------------------------------------------------- roots on the scalp
tri = T; a, b, c = P[tri[:, 0]], P[tri[:, 1]], P[tri[:, 2]]
ar = np.linalg.norm(np.cross(b-a, c-a), axis=1)/2
cen = (a+b+c)/3; ctri = rootdist(cen)
ear = head['ear'][tri].max(1) > 0
crownend = np.linalg.norm(cen-(C+nrm(pb-C)*9.1), axis=1) < 1.5     # the flow splits here; locks rooted on the split stand up like a tuft
sideburn = (np.abs(azi(cen)) > 52) & (np.abs(azi(cen)) < 104) & (cen[:, 1] < 5.3)
def roots(n, lo=0., hi=99., w=None, mask=None, burn=False):
    ok = (ctri > lo) & (ctri < hi) & ~ear & (sdf(cen) > -.5) & (burn | ~sideburn)
    if mask is not None: ok &= mask(cen)
    q = ar*ok
    if w is not None: q = q*w(cen, ctri)
    k = rng.choice(len(tri), n, p=q/q.sum()); u = np.sqrt(rng.random(n)); v = rng.random(n)
    return a[k]*(1-u)[:, None]+b[k]*(u*(1-v))[:, None]+c[k]*(u*v)[:, None]

curves = []   # (points, halfwidth profile, strip, kind, root fade distances, flex, seed)
def add(pts, width, strip, fade, flex, twist=0., bright=.5):
    curves.append(dict(p=pts, w=width, strip=strip, fade=fade, flex=flex, twist=twist, bright=bright))

NS = 18
def tidy(g):
    """a path that doubles back on itself reads as a crumple: find those"""
    d = np.diff(g, axis=1); l = np.linalg.norm(d, axis=-1); far = np.linalg.norm(g[:, 1:]-KNOT, axis=-1) > CFG['stop_near']*1.15; t = d/np.maximum(l, 1e-6)[..., None]
    turn = np.arccos(np.clip((t[:, 1:]*t[:, :-1]).sum(-1), -1, 1))*far[:, 1:]
    short = (l < np.median(l, 1, keepdims=True)*.45)*far
    return (turn.max(1) < np.radians(200/g.shape[1]+16)) & (turn.sum(1) < 3.6) & ~short[:, 1:].any(1)
# 1) shell: one continuous textured surface following the flow, hugging the hair volume
def shell():
    rows = []
    m = CFG['shell_lines']
    for sgn in (-1, 1):
        t = np.linspace(0, 1, m); t = t**.9
        # start points run down the parting (extended below the hairline) to its back end and round it
        ln = pf+(pb-pf)*t[:, None]*1.0; d = nrm(ln-C)
        z = (2*ster(d)-z1-z2)/(z1-z2)
        z = np.clip(z.real, -.9999, .9999)+1j*0
        # elliptic angle: evenly spaced so the ends are covered too
        th = np.linspace(.004, np.pi-.004, m); z = np.cos(th)*1.0002+1j*.012*sgn_z(sgn)
        q = unster((z*(z1-z2)+z1+z2)/2)
        t = np.full(m, 9.)
        for _ in range(40): t -= (sdf(C+q*t[:, None])-.04)*.8       # straight out from the centre, or lines slide across the parting
        p = C+q*t[:, None]
        g = grow(p, np.full(m, .30), np.full(m, CFG['shell_len']), 34, rise=2.2)
        for _ in range(6): g[:, 1:-1] = g[:, 1:-1]*.5+.25*(g[:, :-2]+g[:, 2:])      # iron out any crumple
        bad = np.nonzero(~tidy(g))[0]; good = np.setdiff1d(np.arange(m), bad); print('  shell lines repaired', len(bad))
        for i in bad:
            lo, hi = good[good < i], good[good > i]; lo = lo[-1] if len(lo) else hi[0]; hi = hi[0] if len(hi) else lo; f = 0 if hi == lo else (i-lo)/(hi-lo); g[i] = g[lo]*(1-f)+g[hi]*f
        g = g+grad(g)*np.maximum(.04-sdf(g), 0)[..., None]
        rows.append(g)
    j = (rows[0][-1]+rows[1][-1])/2; d0, d1 = j-rows[0][-1], j-rows[1][-1]        # sew the two halves together behind the parting
    for k in range(8):
        f = (1-k/8)**1.5; rows[0][-1-k] += d0*f; rows[1][-1-k] += d1*f
    return [r+grad(r)*np.maximum(.04-sdf(r), 0)[..., None] for r in rows]
sgn_z = lambda sgn: sgn*LEFT

SH = shell()

# 2) cards
def cards(n, layer, width, strips, length, lo=.15, w=None, tw=.25, flex=.12):
    r = roots(n*6, lo, w=lambda c, h: w(c, h)*~crownend); k = len(r)
    ly = np.clip(layer+rng.normal(0, .14, k), 0, 1.25)
    wd = np.stack([rng.normal(0, .12, k), rng.uniform(-1, 1, k), rng.uniform(0, 1, k)], 1)
    L = length*rng.uniform(.75, 1.15, k)
    g = grow(r, ly, L, NS, wander=wd, rise=1.6); ok = tidy(g); print('  cards kept', ok.mean().round(2)); r, g = r[ok], g[ok]
    keep = [0]                                   # blue-noise thinning so locks cover evenly
    for i in range(1, len(r)):
        if len(keep) >= n: break
        if np.linalg.norm(r[keep]-r[i], axis=1).min() > CFG['card_gap']*width: keep.append(i)
    for i in range(len(r)):
        if len(keep) >= n: break
        if i not in keep: keep.append(i)
    r, g = r[keep], g[keep]; k = len(r)
    wid = width*rng.uniform(.75, 1.25, k)*(.50+.50*ss(.3, 2.2, rootdist(r)))
    return g, wid, rng.choice(strips, k), rng.uniform(-tw, tw, k), rng.random(k)
fr = lambda c, h: .35+1.6*ss(-3, 6, c[:, 2])
Cards = []
def push(g, wid, st, tw, br, prof, flex, fade=None):
    for i in range(len(g)):
        Cards.append(dict(p=g[i], w=wid[i]*prof, strip=int(st[i]), twist=tw[i], bright=br[i], flex=flex, fade=(partfade(g[i]) if fade is None else fade)))
v = np.linspace(0, 1, NS)
body = .22+.78*ss(0, .30, v); body = body*(1-.45*ss(.75, 1, v))
partfade = lambda p: np.minimum(rootdist(p)-CFG['card_inset'], np.abs(side(p))*CFG['part_slope']-.12)
push(*cards(CFG['n_mid'], .62, 1.9, [2, 3], 15, w=fr), body, .08)
push(*cards(CFG['n_out'], .92, 1.25, [4, 5], 14, w=fr, tw=.35), body, .14)
low = lambda c, h: fr(c, h)*(1-.92*ss(11.2, 12.6, c[:, 1])*ss(4.5, 2.5, c[:, 2]))      # none riding high on the crown, where they read as tufts
push(*cards(CFG['n_wisp'], 1.08, 1.0, [6, 7], 11, w=low, tw=.6), body, .3)

# 3) the knot: locks wound round the gathering axis, not quite tidily
def knot():
    R = CFG['knot_r']; ax = SINK; u = E1; w_ = E2; g = []
    for j in range(CFG['n_knot']):
        t0 = np.radians(rng.uniform(12, 118)); f0 = rng.uniform(0, 6.28); sp = np.radians(rng.uniform(130, 240))
        q = np.linspace(0, 1, NS); th = t0+np.radians(rng.uniform(-30, 30))*(q-.5)*2; ph = f0+q*sp
        rr = R*((.74 if j%3 == 0 else rng.uniform(.88, 1.10))+.05*np.sin(q*7+f0))
        x = np.sin(th)*np.cos(ph)*1.12; y = np.sin(th)*np.sin(ph); z = np.cos(th)*.80
        g.append(KNOT+rr[:, None]*(x[:, None]*u+y[:, None]*w_+z[:, None]*ax))
    return np.array(g)
KG = knot(); kn = len(KG)
push(KG, np.where(np.arange(kn)%3 == 0, 2.6, rng.uniform(1.0, 1.7, kn)), np.where(np.arange(kn)%3 == 0, 1, rng.choice([2, 3, 4], kn)), rng.uniform(-.3, .3, kn), rng.random(kn), .55+.45*np.sin(np.pi*v), .1, fade=np.full(NS, 9.))

# 4) loose locks at the temples: hang under gravity, clear of the face
def lock(root, tipdir, L, n, spread, curl, steps, push_out=.20, lead=None):
    """a clump: one guide plus members that share it and drift apart towards the tip"""
    a0, y0 = root; r0 = surf(np.array([a0]), np.array([y0]))[0]
    g = [r0]; s = 0; d = None; st = L/60; sg_ = np.sign(a0)
    for i in range(60):
        p = g[-1]; q = i/59.; nn = grad(p[None])[0]
        if d is None: d = nrm(nn*.50+np.array([sg_*.35, -.25, .10]))
        k = .45+.55*(1-np.exp(-s/2.2))
        want = nrm(np.array([0, -1., 0])+np.array(tipdir)*(1-q)+np.array([sg_*np.sin(s*curl[0]+curl[2]), 0, .6*np.cos(s*curl[0]+curl[2])])*curl[1]*ss(.15, .8, q))
        d = nrm(d*(1-.16*k)+want*.16*k); p = p+d*st; s += st
        dd_ = sdf(p[None])[0]; m = push_out*min(1, s/1.2)
        if dd_ < m: p = p+grad(p[None])[0]*(m-dd_)
        g.append(p)
    g = np.array(g); t_ = np.linspace(0, 60, steps)
    G = np.stack([np.interp(t_, np.arange(61), g[:, c]) for c in range(3)], 1)
    q = np.linspace(0, 1, steps)
    tan = nrm(np.gradient(G, axis=0)); b1 = nrm(np.cross(tan, [0, 0, 1.])); b2 = np.cross(tan, b1)
    M = []; 
    for j in range(n):
        o = rng.normal(0, 1, 2); f = rng.uniform(.8, 1.5); ph = rng.uniform(0, 6.28); am = rng.uniform(.02, .16)
        rad = spread*(.55+.45*np.cos(q*np.pi*1.1)**2+.9*q**2.5); cut = rng.uniform(.62, 1.)
        x = o[0]*rad+am*np.sin(q*L*f*.6+ph)*q; y = o[1]*rad*.6+am*np.cos(q*L*f*.5+ph)*q
        m = G+b1*x[:, None]+b2*y[:, None]
        m = np.stack([np.interp(q*cut, q, m[:, c]) for c in range(3)], 1)
        e = sdf(m); m = m+grad(m)*np.maximum(.06-e, 0)[:, None]
        M.append(m)
    return G, np.array(M)
RS = 11
ribs = []
def rib(p, w, bright, flex, root_a=1.):
    for i in range(len(p)): ribs.append((p[i], w if np.isscalar(w) else w[i], bright if np.isscalar(bright) else bright[i], flex if np.isscalar(flex) else flex[i]))
LG = []
for (a0, y0), tip, L, n, sp, cu, strip in CFG['locks']:
    G, M = lock((a0, y0), tip, L, n, sp, cu, RS); LG.append(G)
    rib(M, rng.uniform(.006, .011, n), rng.uniform(.25, 1, n), 1.)
    if strip is not None:
        q = np.linspace(0, 1, RS); G18 = np.stack([np.interp(v, q, G[:, c]) for c in range(3)], 1)
        Cards.append(dict(p=G18, w=sp*4.6*(.5+.5*ss(0, .2, v))*(1-.5*ss(.6, 1, v)), strip=strip, twist=0., bright=rng.random(), flex=1., fade=v*L))

# 4b) the front: a soft curtain falling to either side of the parting, across the forehead and past the cheekbones
from scipy.interpolate import CubicSpline
def curtain(cs):
    """inner and outer guide as (azimuth, height, distance off the skin); clumps are spread between them"""
    A0, A1 = np.array(cs['inner'], float), np.array(cs['outer'], float); K = cs['clumps']; q = np.linspace(0, 1, 40)
    for j in range(K):
        f = np.clip((j+.5)/K+rng.normal(0, .06), 0, 1); k = A0*(1-f)+A1*f; m = len(k)
        k[1:, 0] += np.cumsum(rng.normal(0, .8, m-1)); k[1:, 1] += rng.normal(0, .22, m-1); k[1:, 2] *= rng.uniform(.75, 1.25)
        o = surf(k[:, 0], k[:, 1]); o = o+grad(o)*k[:, 2:3]
        u = np.r_[0, np.cumsum(np.linalg.norm(np.diff(o, axis=0), axis=1))]; L = u[-1]; g = CubicSpline(u, o)(q*L*rng.uniform(.80, 1.))
        t = nrm(np.gradient(g, axis=0)); nn = grad(g); b = nrm(np.cross(nn, t)); w = cs['wave']; ph = rng.uniform(0, 6.28)
        g = g+b*(w*np.sin(q*L*.55+ph)*ss(.15, .7, q))[:, None]+nn*(w*.6*np.cos(q*L*.5+ph)*ss(.15, .7, q))[:, None]
        g = g+grad(g)*np.maximum(.16-sdf(g), 0)[:, None]*ss(.03, .15, q)[:, None]
        G = np.stack([np.interp(np.linspace(0, 1, NS), q, g[:, c]) for c in range(3)], 1); wd = cs['width']*rng.uniform(.7, 1.25)
        Cards.append(dict(p=G, w=wd*(.35+.65*ss(0, .3, v))*(1-.62*ss(.55, 1, v)), strip=int(rng.choice([4, 5, 6, 7])), twist=rng.uniform(-.35, .35), bright=rng.random(), flex=.55, fade=v*L*1.2-.1))
        n = cs['strands']; M = []; r_ = np.linspace(0, 1, RS)
        for i in range(n):
            lo_ = cs.get('loose', 1.); x = rng.normal(0, .42*lo_); y = rng.normal(0, .10*lo_); sp = .55+.45*np.sin(np.pi*np.minimum(q*1.3, 1))+(1.1 if lo_ == 1 else -.6)*ss(.65, 1, q); am = rng.uniform(.02, .14)*lo_; fq = rng.uniform(.4, .9); p1 = rng.uniform(0, 6.28)
            h = g+b*(x*wd*sp+am*np.sin(q*L*fq+p1)*q)[:, None]+nn*(y*sp+.06+am*.5*np.cos(q*L*fq+p1)*q)[:, None]; cut = 1-rng.beta(1.2, 3)*.55
            h = np.stack([np.interp(r_*cut, q, h[:, c]) for c in range(3)], 1); M.append(h+grad(h)*np.maximum(.05-sdf(h), 0)[:, None])
        rib(np.array(M), rng.uniform(.0055, .0095, n)*cs.get('thin', 1.), rng.uniform(.25, 1, n), .6)
for cs in CFG['curtain']: curtain(cs)
NLOOSE = len(ribs)

# 5) single strands
def strands(n, layer, L, width, lo=.0, hi=99, w=None, wander=.12, free=None, mask=None, rise=1.2, flex=.2, bright=(.2, 1.), freq=1.4, cross=False):
    r = roots(n, lo, hi, w=w, mask=mask); r = r+grad(r)*.01
    wd = np.stack([rng.normal(0, wander, n), rng.uniform(-1, 1, n), rng.uniform(0, 1, n)], 1)
    ly = layer+rng.normal(0, .10, n); LL = rng.uniform(*L, n)
    f = None if free is None else rng.gamma(1.6, free, n)
    g = grow(r, ly, LL, RS, wander=wd, rise=rise, freq=freq, free=f)
    ok = tidy(g); g = g[ok]; n = len(g)
    if cross: # some hairs start on the far side of the parting and fall across it
        c = -np.sign(side(g[:, 2]))*rng.uniform(.0, .42, n)*(rng.random(n) < .8); b = nrm(g[:, 0]-g[:, 2]); g[:, 0] += b*np.abs(c)[:, None]; g[:, 1] += b*np.abs(c)[:, None]*.4
    rib(g, width*rng.uniform(.7, 1.25, n), rng.uniform(*bright, n), flex)
    return g
hl = lambda c, h: np.exp(-np.abs(h)/.5)*ss(-3, 4, c[:, 2])
strands(CFG['n_surface'], 1.06, (7, 14), .0075, .05, w=lambda c, h: .15+1.6*ss(-2, 7, c[:, 2]), wander=.10, rise=2.2)
# the front edge is made of single roots: none on the line itself, thickening over a centimetre and a half
strands(CFG['n_hairline'], .55, (4, 11), .0064, .0, 2.4, w=lambda c, h: ss(-.1, .9, h+.35*cnoise(c, 3.1)[:, 0])*ss(2.6, 1.3, h)*ss(-3, 4, c[:, 2]), wander=.17, rise=2.4)
strands(CFG['n_edge'], .40, (3, 9), .0050, -.15, .8, w=lambda c, h: ss(-3, 4, c[:, 2])*(.4+ss(-.4, .5, cnoise(c, 4.)[:, 1])), wander=.24, rise=2.8)

# hairs that rise out of the parting and fall to either side
strands(CFG['n_part'], .85, (3, 9), .0060, .1, 99, w=lambda c, h: np.exp(-(np.abs(side(c))/.30)**2)*ss(.8, 2.5, c[:, 2]), wander=.14, rise=1.0, cross=True)

def babies(n):
    """fine short hairs along the hairline: grow with the flow, lift, then curl their own way"""
    r = roots(n, -.55, .45, w=lambda c, h: np.exp(-((h-.02)/.28)**2)*(ss(-1, 3, c[:, 2])+.25), burn=True); nn = grad(r)
    D = direction(r, nn, 0); b = np.cross(nn, D)
    ang = rng.normal(0, .55, n); L = np.clip(rng.gamma(3., .55, n), .5, 4.2)
    D = nrm(D*np.cos(ang)[:, None]+b*np.sin(ang)[:, None]+np.array([0, .5, 0])*(r[:, 2:3] > 6))
    burn_ = ((np.abs(azi(r)) > 52) & (np.abs(azi(r)) < 104) & (r[:, 1] < 5.6))[:, None]
    D = np.where(burn_, nrm(np.array([0, -1., -.35])+rng.normal(0, .18, (n, 3))), D); L = np.where(burn_[:, 0], np.minimum(L, 1.1), L)
    lift = np.where(burn_[:, 0], .08, rng.uniform(.05, .45, n)); cur = rng.normal(0, .45, n)*(1-burn_[:, 0]); g = []
    p = r.copy(); d = nrm(D+nn*lift[:, None]); st = L/(RS-1)
    for i in range(RS):
        g.append(p.copy()); m = grad(p); fl = direction(p, m, 0)
        d = nrm(d+np.cross(m, d)*(cur*st)[:, None]+fl*(.35*st*(1-burn_[:, 0]))[:, None]-m*(.30*st*ss(.1, .5, sdf(p)))[:, None]+np.array([0, -.10, 0])*st[:, None])
        p = p+d*st[:, None]; e = sdf(p); p = p+m*np.maximum(.03-e, 0)[:, None]
    rib(np.stack(g, 1), rng.uniform(.0030, .0052, n), rng.uniform(.35, 1, n), .25)
babies(CFG['n_baby'])

def flyaways(n):
    r = roots(n, .3, w=lambda c, h: .3+ss(5, 13, c[:, 1])+.8*ss(0, 7, c[:, 2])); wd = np.stack([rng.normal(0, .3, n), rng.uniform(-1, 1, n), rng.uniform(0, 1, n)], 1)
    g = grow(r, np.full(n, 1.0), rng.uniform(6, 13, n), RS, wander=wd, rise=1., free=rng.gamma(1.5, .28, n), freq=1.8)
    # the free end lets go
    q = np.linspace(0, 1, RS); rl = rng.normal(size=(n, 3)); m = grad(g[:, RS//2])
    out = nrm(m+rl*.7); amp = rng.gamma(1.4, .42, n)
    g = g+out[:, None]*(ss(.35, 1, q)[None]*amp[:, None])[..., None]
    c0 = rng.uniform(0, .35, n); 
    g = np.stack([np.stack([np.interp(c0[i]+(1-c0[i])*q, q, g[i, :, c]) for c in range(3)], 1) for i in range(n)])
    rib(g, rng.uniform(.0035, .0060, n), rng.uniform(.4, 1, n), .5)
flyaways(CFG['n_fly'])

def nape(n):
    r = roots(n, -.1, .9, mask=lambda c: (np.abs(azi(c)) > 105)); nn = grad(r); g = [r]; d = nrm(nn*.5+np.array([0, -1, -.1])+rng.normal(0, .35, (n, 3))); L = rng.uniform(1.5, 6, n); p = r
    for i in range(1, RS):
        d = nrm(d+np.array([0, -.2, 0])+rng.normal(0, .12, (n, 3))); p = p+d*(L/(RS-1))[:, None]; p = p+grad(p)*np.maximum(.06-sdf(p), 0)[:, None]; g.append(p)
    rib(np.stack(g, 1), rng.uniform(.0035, .006, n), rng.uniform(.2, .9, n), .6)
nape(CFG['n_nape'])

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
for g in SH:
    m, R = g.shape[:2]; n = grad(g); t = nrm(np.gradient(g, axis=1)); q_ = g.reshape(-1, 3); fd = np.minimum(partfade(q_), (rootdist(q_)-CFG['shell_inset'])*.6).reshape(m, R); az_ = np.abs(azi(g)); fd = np.where((az_ > 48) & (az_ < 80), np.minimum(fd, (g[..., 1]-4.9)*1.2), fd)   # no under-layer in the sideburns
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
# only the locks may hang over the face
off = ((rootdist(RP.reshape(-1, 3)).reshape(RP.shape[:2]) < -1.1) & (RP[..., 2] > 2)).any(1); nl = NLOOSE; off[:nl] = False
kp = np.nonzero(~off)[0]; kp = np.concatenate([kp[:nl], rng.permutation(kp[nl:])])       # locks first, the rest shuffled: drawing a prefix is a fair thinning
ribs = [ribs[i] for i in kp]; RP = RP[kp]; Rw = np.array([r[1] for r in ribs]); Rb = np.array([r[2] for r in ribs]); Rf = np.array([r[3] for r in ribs])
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
om = np.stack([(sao[ik]*wk).sum(1), (sks[ik]*wk).sum(1), ss(-.15, .9, rootdist(P[sk])[ik]@np.ones(12)/12)], 1).reshape(MH, MW, 3)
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
ch = rootdist(CP2); cp = np.exp(-(np.abs(side(CP2))/.17)**2)*ss(-1.0, 1.5, CP2[:, 2])
print('cap', len(CP2), len(CT2))

# ---------------------------------------------------------------- pack
q16 = lambda x: np.clip(np.round((x-LO)/40*65535), 0, 65535).astype('<u2')
i8 = lambda x: np.clip(np.round(x*127), -127, 127).astype('i1'); u8 = lambda x: np.clip(np.round(x*255), 0, 255).astype('u1')
blob = bytearray(); meta = dict(version=1, seed=A.seed, origin=LO.tolist(), extent=40., centre=C.tolist(), key=key.tolist(), knot=KNOT.tolist(), strips=NSTRIP, ribPoints=RS, head=head['name'], views={})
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
