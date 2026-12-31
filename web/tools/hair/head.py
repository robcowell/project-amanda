"""Head mesh sources for the hair generator: positions, normals, triangles, landmarks, style settings."""
import json, os
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); WEB = os.path.normpath(os.path.join(HERE, '..', '..'))

STYLE = dict(
    scale=1.,
    part_front=[1.9, 9.0, 9.6], part_back=[1.5, 13.2, 3.6], knot_dir=[0, -.46, -1.], knot_r=2.7,
    ear_lift=.22, brush_back=.55, sag=.55, volume=1.6, stop_near=4.0,
    shell_lines=65, shell_cell=8, shell_len=21., card_gap=.55,
    n_mid=70, n_out=95, n_wisp=70, n_knot=34,
    n_surface=600, n_hairline=980, n_part=640, n_baby=720, n_fly=250, n_nape=80,
    hairline_shift=0., peak=.16, recede=.38,          # cm: added to the head's own hairline, widow's point, temple recession
    card_inset=.25, shell_inset=1.0, part_slope=9., part_dip=.60,   # where locks and the under-layer begin behind the hairline; narrowness of the parting
    n_edge=560,
    # soft pieces falling from the parting: (azimuth, height, cm off the skin), root to tip, for the inner and outer edge of the sweep
    curtain=[dict(clumps=9, strands=40, width=1.15, wave=.20,             # her right: the heavier side, crossing the outer forehead
                  inner=[[8, 10.3, .0], [-3, 9.9, .95], [-14, 8.6, 1.15], [-26, 7.0, 1.10], [-39, 5.0, .95], [-50, 2.2, .85], [-53, -2.6, 1.0]],
                  outer=[[4, 11.6, .1], [-14, 11.4, 1.0], [-34, 10.0, 1.1], [-51, 7.4, 1.0], [-62, 4.4, .9], [-66, 1.2, .9], [-65, -3.8, 1.2]]),
             dict(clumps=6, strands=40, width=1.0, wave=.20,              # her left: lighter and shorter
                  inner=[[13, 10.3, .0], [21, 9.8, .85], [30, 8.4, 1.0], [39, 6.6, 1.0], [48, 4.2, .90], [54, 1.4, .80], [54, -1.2, .95]],
                  outer=[[14, 11.6, .1], [30, 11.2, .95], [44, 9.4, 1.0], [55, 7.0, .95], [64, 4.2, .9], [68, 1.0, .9], [67, -3.4, 1.2]]),
             # thin wisps in front of those
             dict(clumps=2, strands=16, width=.34, wave=.34, loose=1.1, thin=.75, inner=[[9, 10.0, .0], [0, 9.2, .8], [-9, 7.9, 1.0], [-20, 6.4, .95], [-34, 5.0, .8], [-47, 1.8, .7], [-49, -1.6, .8]], outer=[[3, 10.4, .0], [-9, 9.6, .8], [-22, 7.8, .9], [-36, 5.6, .8], [-48, 2.6, .8], [-52, -4.0, .9]][:1]+[[-5, 9.9, .7], [-16, 8.9, .9], [-28, 7.2, .9], [-40, 5.0, .8], [-50, 1.8, .8], [-52, -4.0, .9]]),
             dict(clumps=1, strands=14, width=.32, wave=.34, loose=1.1, thin=.75, inner=[[15, 10.0, .0], [22, 9.0, .7], [30, 7.4, .9], [40, 5.2, .8], [49, 2.0, .7], [51, -2.6, .8]], outer=[[16, 10.3, .0], [25, 9.4, .8], [35, 7.8, .9], [45, 5.4, .8], [52, 1.8, .8], [53, -4.0, .9]])],
    # (azimuth, height) of the root, drift, length, strands, spread, (curl rate, amount, phase), card strip
    locks=[[[51, 8.4], [.05, .0, .05], 10.0, 30, .12, [.60, .30, 2.4], None],
           [[-52, 8.2], [-.05, .0, .05], 8.0, 26, .11, [.65, .30, 3.], None],
           [[66, 3.0], [.0, .0, .0], 3.6, 10, .07, [.5, .1, 1.], None],
           [[-66, 3.0], [-.0, .0, .0], 3.2, 10, .07, [.5, .1, 2.], None]],
    key=[-.60, .50, .63]   # keep equal to LIGHTS[0].dir in src/face/light.js
    )

def normals(P, T):
    n = np.zeros_like(P); f = np.cross(P[T[:, 1]]-P[T[:, 0]], P[T[:, 2]]-P[T[:, 0]])
    for k in range(3): np.add.at(n, T[:, k], f)
    return n/np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)

def load_head(which='auto'):
    """The frozen rest-pose skin from the face part, refined so that nearest-point distances are smooth."""
    F = os.path.join(WEB, 'tools', 'face', 'out', 'head.obj'); J = json.load(open(os.path.join(WEB, 'assets', 'face', 'skull.json')))
    P, T = [], []
    for l in open(F):
        if l.startswith('v '): P.append([float(x) for x in l.split()[1:4]])
        elif l.startswith('f '):
            q = [int(x.split('/')[0])-1 for x in l.split()[1:]]
            for k in range(1, len(q)-1): T.append([q[0], q[k], q[k+1]])
    P, T = np.array(P), np.array(T); n0 = normals(P, T)
    for _ in range(1):          # curved midpoint subdivision (Phong tessellation)
        e = np.sort(np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]), 1); E, inv = np.unique(e, axis=0, return_inverse=True); inv = inv.ravel()+len(P); m = len(T)
        a, b = E[:, 0], E[:, 1]; mid = (P[a]+P[b])/2
        pr = lambda i: mid-n0[i]*((mid-P[i])*n0[i]).sum(1, keepdims=True)
        mid = mid*.4+.6*(pr(a)+pr(b))/2; ab, bc, ca = inv[:m], inv[m:2*m], inv[2*m:]
        P = np.concatenate([P, mid]); T = np.concatenate([np.stack([T[:, 0], ab, ca], 1), np.stack([ab, T[:, 1], bc], 1), np.stack([ca, bc, T[:, 2]], 1), np.stack([ab, bc, ca], 1)]); n0 = normals(P, T)
    lo, hi = np.array(J['ear']['left']['min']), np.array(J['ear']['left']['max']); Q = P*np.where(P[:, :1] < 0, [-1, 1, 1], [1, 1, 1])
    ear = ((Q[:, 0] > lo[0]+.1) & (Q[:, 1] > lo[1]-.1) & (Q[:, 1] < hi[1]+.1) & (Q[:, 2] > lo[2]-.1) & (Q[:, 2] < hi[2]+.1)).astype(int)
    c = np.array(J['centre']); h = np.array(J['hairline']['points']); az = np.degrees(np.arctan2(h[:, 0]-c[0], h[:, 2]-c[2]))
    keep = [0]
    for i in range(1, len(az)):
        if az[i] > az[keep[-1]]+.6: keep.append(i)
    cfg = dict(STYLE); cfg['hairline'] = [[float(az[i]) if k else 0., float(h[i, 1])] for k, i in enumerate(keep)]+[[180.5, float(h[-1, 1])]]
    return dict(name='face', pos=P, nor=n0, tri=T, ear=ear, inner=np.zeros(len(P), bool), centre=J['centre'], landmarks=J['landmarks'], cfg=cfg)
