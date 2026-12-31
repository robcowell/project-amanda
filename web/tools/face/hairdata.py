"""Publish the frozen head for the hair part: assets/face/skull.json + tools/face/out/head.obj"""
import json, os, numpy as np, ict, shape
from embreex import rtcore_scene as rs; from embreex.mesh_construction import TriangleMesh
W = os.path.dirname(os.path.abspath(__file__)) + '/../../'
w, b, P, eyes = shape.amanda(); D = shape.D; L = P[D['lm']]
q = np.concatenate([D['q'][slice(*ict.P[k])] for k in ('face', 'head')]); t = ict.tris(q); n = ict.vnormals(P, t)
sc = rs.EmbreeScene(); TriangleMesh(sc, P[t].astype('f4'))
def hit(o, d):
    d = d / np.linalg.norm(d, axis=-1, keepdims=True); o = np.broadcast_to(o, d.shape); r = sc.run((o + d * 40).astype('f4'), (-d).astype('f4'), output=1)
    ok = r['geomID'] >= 0; return np.where(ok, 40 - r['tfar'], np.nan)
C = np.array([0, 5., -.5])
nt, npn = 65, 128
th = np.pi * np.arange(nt) / (nt - 1); ph = 2 * np.pi * np.arange(npn) / npn
U = np.stack(np.broadcast_arrays(np.sin(th)[:, None] * np.sin(ph), np.cos(th)[:, None], np.sin(th)[:, None] * np.cos(ph)), -1)
r = hit(C, U.reshape(-1, 3)).reshape(nt, npn)
brow = L[[19, 20, 23, 24]].mean(0)[1]; sub = L[33][1]; chin = L[8][1]
tri_y = 9.95
nv_ = ict.V['head'][1]; earv = (np.abs(P[:nv_, 0]) > 7.15) & (P[:nv_, 1] > -1.8) & (P[:nv_, 1] < 4.6) & (P[:nv_, 2] > -2.6) & (P[:nv_, 2] < 2.4); e = P[:nv_][earv & (P[:nv_, 0] > 0)]
ear = dict(min=e.min(0).round(2).tolist(), max=e.max(0).round(2).tolist())
ctrl = np.array([[0, tri_y, 9.6], [1.5, tri_y + .06, 9.2], [3.0, tri_y - .22, 8.2], [4.2, tri_y - .95, 7.1], [5.0, tri_y - 2.05, 6.2], [5.6, 6.7, 5.4], [6.2, 5.3, 4.6], [6.7, 3.8, 3.6], [7.0, 2.5, 2.9],
                 [7.05, 2.7, 2.1], [7.1, 4.2, 1.5], [7.2, 4.85, 0], [7.1, 4.5, -1.6], [6.9, 2.8, -2.9], [6.5, .6, -3.6], [5.6, -1.4, -4.4], [3.6, -2.7, -5.6], [1.6, -3.0, -6.2], [0, -2.8, -6.6]])
import trimesh
tm = trimesh.Trimesh(P[:nv_], t[~earv[t].any(1)], process=False)
from scipy.interpolate import CubicSpline
near = lambda X: tm.nearest.on_surface(X)[0]
ctrl[:, :] = np.where(np.arange(len(ctrl))[:, None] % 100 >= 0, near(ctrl), ctrl); ctrl[0, 0] = ctrl[-1, 0] = 0
s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(ctrl, axis=0), axis=1))]; H = near(CubicSpline(s, ctrl)(np.linspace(0, s[-1], 110))); H[0, 0] = H[-1, 0] = 0
line = H
d = H - C; d /= np.linalg.norm(d, axis=1)[:, None]
# scalp mask on the direction grid: inside the closed hairline seen from C (winding in an azimuthal map about the crown-back)
A = np.array([0, .55, -.84]); A /= np.linalg.norm(A); E1 = np.array([1., 0, 0]); E2 = np.cross(A, E1)
def az(u):
    a = np.arccos(np.clip(u @ A, -1, 1)); x, y = u @ E1, u @ E2; m = np.maximum(np.hypot(x, y), 1e-9); return np.stack([x / m * a, y / m * a], -1)
from matplotlib.path import Path
full = np.concatenate([d, (d * [-1, 1, 1])[::-1]]); pa = az(full); g = az(U.reshape(-1, 3)); ins = Path(pa).contains_points(g)
dist = np.min(np.linalg.norm(U.reshape(-1, 3)[:, None] - full[None], axis=2), 1) * r.reshape(-1); sd = np.where(ins, dist, -dist).reshape(nt, npn)   # cm, + inside
def vert_sd(X):
    u = X - C; u /= np.linalg.norm(u, axis=1)[:, None]; i = Path(pa).contains_points(az(u)); dd = np.array([np.linalg.norm(full - v, axis=1).min() for v in u]) * np.linalg.norm(X - C, axis=1); return np.where(i, dd, -dd)
if __name__ == '__main__':
    J = dict(frozen=True, units='cm', centre=C.tolist(), pivot=shape.PIVOT.tolist(), crown=[0, float(np.nanmax(C[1] + r[0, 0])), float(C[2])],
             radius=dict(nt=nt, np=npn, note='r[i*np+j], theta=pi*i/(nt-1) from +y, phi=2pi*j/np from +z towards +x', r=np.nan_to_num(r, nan=0).round(2).ravel().tolist()),
             scalp=dict(note='signed cm to the hairline on the same grid, + inside the hair', sd=sd.round(2).ravel().tolist()),
             hairline=dict(note='+x side, front centre to nape; mirror x for the other side', points=line.round(3).tolist()),
             ear=dict(left=ear, note='mirror x for the right'), landmarks=dict(brow_y=round(float(brow), 2), trichion_y=round(float(tri_y), 2), subnasale_y=round(float(sub), 2), chin=L[8].round(2).tolist(),
             nose_tip=L[30].round(2).tolist(), jaw_L=L[12].round(2).tolist(), browL=L[22:27].round(2).tolist(), browR=L[17:22].round(2).tolist()),
             eyes=dict(L=eyes[0][0].round(3).tolist(), R=eyes[1][0].round(3).tolist(), r=round(float(eyes[0][1]), 3)))
    os.makedirs(W + 'assets/face', exist_ok=True); json.dump(J, open(W + 'assets/face/skull.json', 'w'), separators=(',', ':'))
    os.makedirs(W + 'tools/face/out', exist_ok=True); nv = ict.V['head'][1]
    with open(W + 'tools/face/out/head.obj', 'w') as f:
        for v in P[:nv]: f.write('v %.4f %.4f %.4f\n' % tuple(v))
        for a in q: f.write('f ' + ' '.join(str(i + 1) for i in a if i >= 0) + '\n')
    print({k: v for k, v in J.items() if k not in ('radius', 'scalp', 'hairline')}); print(line[::8].round(2).tolist()); print(P[:nv].min(0), P[:nv].max(0), np.isnan(r).sum())
    import clay
    alb = np.tile([.80, .60, .50], (len(P), 1)); alb[:nv] = np.where((vert_sd(P[:nv]) > 0)[:, None], [.12, .08, .06], alb[:nv])
    from PIL import Image; qa = np.concatenate([D['q'][slice(*ict.P[k])] for k in ('face', 'head', 'socketM', 'socketEL', 'socketER', 'gums', 'teeth')])
    Image.fromarray(np.concatenate([clay.clay(P, qa, eyes, yaw=y, w=360, h=560, cy=-1, H=36, alb=alb) for y in (0, 35, 90, 180)], 1)).save(ict.CACHE + '/hairline.jpg')
