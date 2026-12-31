"""clay.py with the key light on picture right."""
import os,sys; H=os.path.dirname(os.path.abspath(__file__))+'/'; REF=H+'../../../work/reference/'; OUT=os.environ.get('FIT_OUT',H+'../../../work/fit/'); os.makedirs(OUT,exist_ok=True); sys.path[:0]=[H,H+'..']
"""Fast grey-clay stills with embree, for judging shape only."""
import sys; pass; import numpy as np, ict
KEY=[.70,.45,.95]
from embreex import rtcore_scene as rs; from embreex.mesh_construction import TriangleMesh
def clay(P, q, eyes, w=380, h=480, yaw=0, cy=0.5, H=27, dist=150, alb=None):
    t = ict.tris(q); n = ict.vnormals(P, t); sc = rs.EmbreeScene(); TriangleMesh(sc, P[t].astype('f4'))
    a = np.radians(yaw); Ry = np.array([[np.cos(a), 0, np.sin(a)], [0, 1, 0], [-np.sin(a), 0, np.cos(a)]])  # head yaw towards +x
    ys, xs = np.mgrid[0:h, 0:w]; px = (xs + .5 - w / 2) / h * H; py = cy - (ys + .5 - h / 2) / h * H
    o = np.array([0, cy, dist]); d = np.stack([px, py - 0, np.zeros_like(px)], -1).reshape(-1, 3) - o; d /= np.linalg.norm(d, axis=1)[:, None]
    O = np.tile(o @ Ry, (len(d), 1)); Dd = d @ Ry
    r = sc.run(O.astype('f4'), Dd.astype('f4'), output=1); hit = r['geomID'] >= 0; pid = r['primID']; u, v = r['u'], r['v']; tf = r['tfar']
    N = np.zeros((len(d), 3)); T = t[pid[hit]]; uu, vv = u[hit][:, None], v[hit][:, None]
    N[hit] = n[T[:, 0]] * (1 - uu - vv) + n[T[:, 1]] * uu + n[T[:, 2]] * vv; X = O + Dd * np.where(hit, tf, 0)[:, None]
    col = np.ones((len(d), 3)) * [.86, .89, .92]; A = np.ones((len(d), 3)) * [.80, .60, .50]
    if alb is not None: A[hit] = alb[T[:, 0]]
    eye = np.zeros(len(d), bool)
    for c, R in eyes:
        oc = O - c; b = (oc * Dd).sum(1); cc = (oc ** 2).sum(1) - R * R; q_ = b * b - cc; s = -b - np.sqrt(np.maximum(q_, 0)); m = (q_ > 0) & (s < np.where(hit, tf, 1e9))
        X[m] = (O + Dd * s[:, None])[m]; N[m] = ((X - c) / R)[m]; z = np.degrees(np.arccos(np.clip(N[m] @ (np.array([0, 0, 1.])), -1, 1)))
        A[m] = np.where((z < 8.5)[:, None], .02, np.where((z < 23)[:, None], [.20, .25, .22], [.78, .76, .74])); hit = hit | m; eye |= m
    N /= np.maximum(np.linalg.norm(N, axis=1), 1e-9)[:, None]; N = np.where(((N * Dd).sum(1) > 0)[:, None], -N, N)
    I = np.where(hit)[0]; rng = np.random.default_rng(1); L = np.zeros(len(d)); K = 48
    key = np.array(KEY) @ Ry; key /= np.linalg.norm(key)
    for k in range(K):
        if k % 2: dr = key + rng.normal(size=(len(I), 3)) * .22; wt = 1.5
        else: dr = rng.normal(size=(len(I), 3)); wt = 1.0
        dr /= np.linalg.norm(dr, axis=1)[:, None]; c = (dr * N[I]).sum(1)
        if not k % 2: dr = np.where((c < 0)[:, None], -dr, dr); c = np.abs(c)
        occ = sc.run((X[I] + N[I] * .03).astype('f4'), dr.astype('f4'), output=0) if False else sc.run((X[I] + N[I] * .03).astype('f4'), dr.astype('f4')) >= 0
        L[I] += wt * np.clip(c, 0, 1) * ~occ
    c = A * (L / K * 1.35)[:, None]; col[hit] = c[hit]; im = np.clip(col, 0, None); im = im / (1 + im * .25) * 1.1
    return (np.clip(im, 0, 1) ** (1 / 2.2) * 255).astype('u1').reshape(h, w, 3)
