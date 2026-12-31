"""Head mesh sources for the hair generator: positions, normals, triangles, landmarks, style settings."""
import json, os
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); WEB = os.path.normpath(os.path.join(HERE, '..', '..'))

STYLE = dict(
    scale=1., hairline_shift=0., peak=.10, recede=.20,          # cm: added to the head's own hairline, widow's point, temple recession
    shell_lines=65, shell_cell=8,
    # All heights are in head coordinates (her pupils are at y 3.5), widths in cm from the midline, azimuths in degrees from straight ahead.
    bob=dict(
        part_az=2.5, part_x=.35, crown=[.03, .80, -.60], part_share=.60,      # parting: front end, bow to her left, whorl, share of the hair that leaves it before the whorl
        lift=[34, 46, 42, 34], skin=.05, volume=1.25,                          # how far up the hair goes before it falls (front, side, behind the ear, back), cm off the skull on top
        front_az=[[7, 35], [5, 38], [3.5, 41], [1.5, 46], [0, 50], [-1.5, 56], [-3, 65], [-4.5, 73], [-6, 78], [-9, 82]],   # the front edge: down the temple and cheek, then back behind the jaw
        wide_long=[[5, 8.05], [3.5, 8.35], [1, 8.6], [-1, 8.6], [-2.5, 8.35], [-4, 8.05], [-5.5, 8.0], [-7, 7.9], [-9, 7.6]], lean=.35,   # lean: her right side is that much fuller low down, her left slimmer
        wide_short=[[5, 8.3], [3.5, 8.65], [1, 8.95], [-1, 9.1], [-3, 9.0], [-9, 8.8]],
        fall=.50, flick=1.0, flick_len=2.6, inward=.22, wave=1.,
        sections=[10, 7], gather=.55, ends_long=[-8.6, -6.7], ends_short=[-3.2, -.9], ends_front=-8.0, back_longer=.4,
        sheets=[[.30, -7.3, 1.1], [.70, -6.6, 1.4]], sheet_inset=.12,          # layer, end height, raggedness
        # count, share cut short, layer from, to, crowding to the front, width, atlas strips, how far from the parting they may start
        locks=[[80, .0, .25, .65, 1.2, 1.9, [2, 2, 3], .8], [130, .28, .60, 1.0, 1.3, 1.45, [2, 3, 4], .6], [110, .42, .80, 1.12, 1.25, .95, [4, 5, 6, 7], .5]],
        strands=dict(body=820, edge=170, ends=760, wisps=170, fly=130, hairline=300, hairedge=200, part=420, cross=90, crown=200, baby=220), points=12),
    key=[.55, .29, .79]   # keep equal to LIGHTS[0].dir in src/face/light.js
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
    e = ear > 0; x0 = 7.0
    if np.abs(P[e, 0]).max() > 8.0: x = np.abs(P[e, 0]); P[e, 0] = np.sign(P[e, 0])*np.where(x > x0, x0+(x-x0)*.4, x); n0 = normals(P, T); print('ears pinned back for growing: the head part has not done it')
    c = np.array(J['centre']); h = np.array(J['hairline']['points']); az = np.degrees(np.arctan2(h[:, 0]-c[0], h[:, 2]-c[2]))
    keep = [0]
    for i in range(1, len(az)):
        if az[i] > az[keep[-1]]+.6: keep.append(i)
    cfg = dict(STYLE); cfg['hairline'] = [[float(az[i]) if k else 0., float(h[i, 1])] for k, i in enumerate(keep)]+[[180.5, float(h[-1, 1])]]
    return dict(name='face', pos=P, nor=n0, tri=T, ear=ear, inner=np.zeros(len(P), bool), centre=J['centre'], landmarks=J['landmarks'], cfg=cfg)
