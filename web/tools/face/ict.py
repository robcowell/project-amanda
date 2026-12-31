"""Load ICT-FaceKit light (MIT) once and cache it as arrays. Units ~1 cm, +x = her left, +z = viewer."""
import json, os, numpy as np
R = os.environ.get('ICT', '/home/user/usc-ict/ict-facekit') + '/FaceXModel/'
CACHE = os.environ.get('FACE_CACHE', os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../work/face-cache'))
os.makedirs(CACHE, exist_ok=True)
# vertex ranges (end exclusive) and polygon ranges, from the ICT README
V = dict(face=(0, 9409), head=(9409, 11248), socketM=(11248, 13294), socketEL=(13294, 13678), socketER=(13678, 14062),
         gums=(14062, 17039), teeth=(17039, 21451), eyeL=(21451, 23021), eyeR=(23021, 24591), lacL=(24591, 24795), lacR=(24795, 24999),
         blendL=(24999, 25023), blendR=(25023, 25047), occL=(25047, 25199), occR=(25199, 25351), lashL=(25351, 26035), lashR=(26035, 26719))
P = dict(face=(0, 9230), head=(9230, 11144), socketM=(11144, 13226), socketEL=(13226, 13630), socketER=(13630, 14034), gums=(14034, 17006),
         teeth=(17006, 21496), eyeL=(21496, 23094), eyeR=(23094, 24692), lacL=(24692, 24855), lacR=(24855, 25018), blendL=(25018, 25033),
         blendR=(25033, 25048), occL=(25048, 25176), occR=(25176, 25304), lashL=(25304, 25844), lashR=(25844, 26384))
def _obj(n): return np.array([l.split()[1:4] for l in open(R + n + '.obj') if l.startswith('v ')], np.float64)
def load():
    f = CACHE + '/ict.npz'
    if not os.path.exists(f):
        from concurrent.futures import ProcessPoolExecutor
        names = sorted(x[:-4] for x in os.listdir(R) if x.endswith('.obj'))
        with ProcessPoolExecutor(4) as ex: vs = list(ex.map(_obj, names))
        d = {n: v for n, v in zip(names, vs)}; b = d['generic_neutral_mesh']
        ids = np.stack([d['identity%03d' % i] - b for i in range(100)]).astype('f4')
        ex_ = [n for n in names if not n.startswith('identity') and n != 'generic_neutral_mesh']
        exd = np.stack([d[n] - b for n in ex_]).astype('f4')
        vt = []; q = []; qt = []
        for l in open(R + 'generic_neutral_mesh.obj'):
            if l.startswith('vt '): vt.append([float(x) for x in l.split()[1:3]])
            elif l.startswith('f '):
                t = [x.split('/') for x in l.split()[1:]]; a = [int(x[0]) - 1 for x in t]; c = [int(x[1]) - 1 for x in t]
                if len(a) == 3: a.append(-1); c.append(-1)
                q.append(a); qt.append(c)
        np.savez(f, base=b, ids=ids, ex=exd, exn=np.array(ex_), vt=np.array(vt), q=np.array(q), qt=np.array(qt),
                 lm=np.array(json.load(open(R + 'vertex_indices.json'))['idx_to_landmark_verts']))
    with np.load(f) as z: return {k: z[k] for k in z.files}
def tris(q):
    q = np.asarray(q); a = q[:, [0, 1, 2]]; m = q[:, 3] >= 0; return np.concatenate([a, q[m][:, [0, 2, 3]]])
def vnormals(p, t):
    n = np.zeros_like(p); fn = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]])
    for k in range(3): np.add.at(n, t[:, k], fn)
    return n / np.maximum(np.linalg.norm(n, axis=1), 1e-12)[:, None]
