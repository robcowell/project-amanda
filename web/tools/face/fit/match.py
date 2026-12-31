"""Shots for shot.cjs that show our head through the camera solved from Rob's picture: python3 fit/match.py > shots.json"""
import sys, json, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)) + '/..'); import numpy as np, rig, shape as SH
from scipy.optimize import least_squares; from scipy.spatial.transform import Rotation as Ro; from fit import Cam, EXN, NID, LM, OUT
P, M = rig.build(); z = np.load(OUT + 'best.npz'); x = z['x']; I = LM[:68]; T = Cam(127).proj(P[I] - SH.SHIFT, x[:6])
def ours(p, pts, D=121., eye=3.42):                     # the same arithmetic as frame() in src/face/index.js
    yaw, pit, rol, cx, cy, h = p; R = Ro.from_euler('YXZ', [yaw, -pit, -rol], degrees=True).as_matrix(); X = (pts - SH.PIVOT) @ R.T + SH.PIVOT; d = D + 6 - X[:, 2]; f = 2 * D / h
    return np.c_[530 + 500 * (X[:, 0] - cx) * f / d, 500 - 500 * ((X[:, 1] - eye) * f / d - 2 * (cy - eye) / h * (D / (D + 6)) * 0 + 2 * (eye - cy) / h * (D / (D + 6)))]
s = least_squares(lambda p: (ours(p, P[I]) - T).ravel(), [0, -6, 0, 0, -2, 19]); print('rms px', np.sqrt((s.fun ** 2).mean()).round(2), s.x.round(2), file=sys.stderr)
yaw, pit, rol, cx, cy, h = map(float, s.x); ex = {k: round(float(v), 3) for k, v in zip(EXN, x[6 + NID:]) if v > .02}; ex.update(mouthLowerDown_L=.34, mouthLowerDown_R=.38, mouthUpperUp_L=.22, mouthUpperUp_R=.22)      # her open lips in the picture; the last four by eye
sh = dict(w=1060, h=1000, view=dict(cx=cx, cy=cy, height=h), head=dict(yaw=yaw, pitch=pit, roll=rol), eyes=dict(yaw=-yaw, pitch=-pit), curves=ex)
print(json.dumps([dict(sh, out='same1.png'), dict(sh, out='same1-light.png', debug=2)]))
