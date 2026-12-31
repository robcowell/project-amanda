"""Cut the lips and upper incisors out of a face mesh, with every mouth curve's deltas, for closure tests on real geometry.
usage: extract_lips.py ict  <FaceXModel dir>            out.json   (generic ICT-FaceKit light mesh)
       extract_lips.py mesh <face.json + .bin of build_mesh.py> out.json   (warped, subdivided)
       extract_lips.py rig  <rig.npz of tools/face/rig.py>     out.json   (Amanda herself; ICT set as for tools/face/ict.py)
Needs numpy. Units cm. Then: node tools/mouth/calibrate.mjs out.json.gz"""
import sys, json, base64, heapq, os, numpy as np
CURVES='jawOpen jawLeft jawRight mouthClose mouthSmile_L mouthSmile_R mouthDimple_L mouthDimple_R mouthPucker mouthFunnel mouthPress_L mouthPress_R mouthLowerDown_L mouthLowerDown_R mouthUpperUp_L mouthUpperUp_R mouthStretch_L mouthStretch_R mouthRollLower mouthRollUpper cheekPuff_L cheekPuff_R'.split()
UP=[5711,5533,6216]; LO=[5967-1,5517,6470]   # ICT inner-lip landmark vertices 61-63, 67-65
kind,src,out=sys.argv[1:4]
if kind=='ict':
    R=src.rstrip('/')+'/'
    vt=lambda n:np.array([l.split()[1:4] for l in open(R+n+'.obj') if l.startswith('v ')],float)
    B=vt('generic_neutral_mesh'); D={c:vt(c)-B for c in CURVES}
    F=[[int(t.split('/')[0])-1 for t in l.split()[1:]] for l in open(R+'generic_neutral_mesh.obj') if l.startswith('f ')]
    tri=np.array([[f[0],f[j],f[j+1]] for f in F for j in range(1,len(f)-1)]); shell=lambda i:i<13294
    teeth=np.arange(17039,21451); triT=tri[(tri.min(1)>=17039)&(tri.max(1)<21451)]; tri=tri[tri.max(1)<13294]
elif kind=='rig':
    z=np.load(src); B=z['P'].astype(float); M={str(n):d.astype(float) for n,d in zip(z['n'],z['d'])}; D={c:M[c] for c in CURVES}
    R=os.environ.get('ICT','/home/user/usc-ict/ict-facekit')+'/FaceXModel/'
    F=[[int(t.split('/')[0])-1 for t in l.split()[1:]] for l in open(R+'generic_neutral_mesh.obj') if l.startswith('f ')]
    tri=np.array([[f[0],f[j],f[j+1]] for f in F for j in range(1,len(f)-1)])
    teeth=np.arange(17039,21451); triT=tri[(tri.min(1)>=17039)&(tri.max(1)<21451)]; tri=tri[tri.max(1)<13294]
else:
    J=json.load(open(src)); b=open(src[:-5]+'.bin','rb').read()
    g=lambda r,t:np.frombuffer(b,t,r[1],r[0]).copy()
    B=g(J['pos'],'f4').reshape(-1,3).astype(float); D={}
    for m in J['morphs']:
        if m['name'] in CURVES: d=np.zeros_like(B); d[g(m['idx'],'u4')]=g(m['d'],'f4').reshape(-1,3); D[m['name']]=d
    part=g(J['part'],'u1'); tri=g(J['tri'],'u4').reshape(-1,3); tri=tri[(part[tri]<=1).all(1)]
    teeth=np.arange(J['nS'],J['nS']+J['nT']); triT=g(J['triT'],'u4').reshape(-1,3)
adj={}
for a,b_,c in tri:
    for x,y in ((a,b_),(b_,c),(c,a)): adj.setdefault(int(x),set()).add(int(y)); adj.setdefault(int(y),set()).add(int(x))
def geo(s,lim):
    d={i:0. for i in s}; h=[(0.,i) for i in s]
    while h:
        q,i=heapq.heappop(h)
        if q>d[i]: continue
        for j in adj[i]:
            r=q+float(np.linalg.norm(B[i]-B[j]))
            if r<lim and r<d.get(j,9e9): d[j]=r; heapq.heappush(h,(r,j))
    return d
du,dl=geo(UP,3.2),geo(LO,3.2)
upper={i for i in du if du[i]<dl.get(i,9e9)}; lower={i for i in dl if dl[i]<=du.get(i,9e9)}
# keep what can become the edge of the opening: within 1.1 cm of the lip line in height
y0=B[UP][:,1].mean()
keep=lambda S:{i for i in S if abs(B[i][1]-y0)<.62 and abs(B[i][0])<2.6 and B[i][2]>B[UP][:,2].mean()-1.5}
upper,lower=keep(upper),keep(lower)
moves=np.abs(D['jawOpen'][teeth]).max(1); ut=set(teeth[moves<1e-5].tolist())
uT=[t for t in triT.tolist() if all(i in ut and abs(B[i][0])<1.0 and B[i][2]>B[list(ut)][:,2].max()-1.3 for i in t)]
ids=sorted(upper|lower|{i for t in uT for i in t}); ix={v:k for k,v in enumerate(ids)}
T=lambda S:[[ix[int(i)] for i in t] for t in tri.tolist() if all(i in S for i in t)]
q=lambda a:base64.b64encode(np.round(a*2000).clip(-32767,32767).astype('<i2').tobytes()).decode()
js={'about':'lips and upper incisors cut from ICT-FaceKit (MIT) by tools/mouth/extract_lips.py; int16 = cm*2000','source':kind,'n':len(ids),'pos':q(B[ids]),'upper':T(upper),'lower':T(lower),'teeth':[[ix[i] for i in t] for t in uT],'d':{c:q(D[c][ids]) for c in CURVES}}
import gzip; open(out,"wb").write(gzip.compress(json.dumps(js,separators=(",",":")).encode(),9,mtime=0)); print(len(ids),len(js['upper']),len(js['lower']),len(js['teeth']),os.path.getsize(out))
