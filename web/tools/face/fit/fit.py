"""Fits ICT-FaceKit identity, camera and small corrections to marks.py. Writes OUT/best.npz and tools/face/her.npz."""
import os,sys; H=os.path.dirname(os.path.abspath(__file__))+'/'; REF=H+'../../../work/reference/'; OUT=os.environ.get('FIT_OUT',H+'../../../work/fit/'); os.makedirs(OUT,exist_ok=True); sys.path[:0]=[H,H+'..']
import sys,numpy as np; from scipy.optimize import least_squares; from scipy.spatial import cKDTree
from chains import *; from marks import *
S=OUT
NID=50; sg=np.array([-1.,1,1]); mt=cKDTree(B); _,mir=mt.query(B*sg); 
sym=lambda d:.5*(d+d[...,mir,:]*sg)
IDS=np.stack([sym(D['ids'][i].astype('f8')) for i in range(NID)]); names=list(D['exn'])
EXN=['mouthUpperUp_L','mouthUpperUp_R','mouthLowerDown_L','mouthLowerDown_R','mouthStretch_L','mouthStretch_R','mouthFunnel','mouthPucker','mouthSmile_L','mouthSmile_R','mouthShrugUpper']; EX=np.stack([D['ex'][names.index(n)] for n in EXN]).astype('f8'); NE=len(EXN)
Bs=sym(B-0)+0; Bs=.5*(B+B[mir]*sg)
def nose_down(P,deg,c0=np.array([0,2.2,10.3])):
    ss=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1)); g=np.exp(-((P[:,0]/1.9)**2+((P[:,1]-.2)/1.75)**2)**1.5)*ss(9.2,11.2,P[:,2])*np.radians(deg); y,z=P[:,1]-c0[1],P[:,2]-c0[2]; Q=P.copy(); Q[:,1]=c0[1]+y*np.cos(g)-z*np.sin(g); Q[:,2]=c0[2]+y*np.sin(g)+z*np.cos(g); return Q
NOSE=9.; Bs=nose_down(Bs,NOSE)
face=np.arange(9409); tri=ict.tris(D['q'][:9230]); inv=np.zeros(9409,bool); inv[np.unique(tri)]=1
m=lambda ids:mir[np.asarray(ids)]
cR=dict(lidUR=path(L(36,37,38,39)),lidLR=path(L(36,41,40,39)),lipUO=path(L(48,49,50,51,52,53,54)),lipLO=path(L(48,59,58,57,56,55,54)),lipUI=path(L(60,61,62,63,64)),lipLI=path(L(60,67,66,65,64)),browR=path(L(17,18,19,20,21)),browL=path(L(22,23,24,25,26)))
cR['lidUL']=path(L(42,43,44,45)); cR['lidLL']=path(L(42,47,46,45))
WT=dict(lidUR=.6,lidUL=.6,lidLR=1,lidLL=1,lipUO=1,lipLO=1,lipUI=.7,lipLI=.7,browR=.12,browL=.12)
PV={'sub':LM[33],'baseR':LM[31],'baseL':LM[35]}
CORN=[(36,(257,206)),(39,(412,226)),(42,(601,222)),(45,(752,208)),(48,(381,561)),(54,(626,560))]
ALA=np.array([5204,5214,5223,5213,5208,5031,5312,5098,5030,5202,5313,5212,5311,5229]); ale=lambda P,s:(lambda c:c[np.argmax(P[c,0]*s)])(ALA if s>0 else mir[ALA])
def rot(r): 
    a=np.linalg.norm(r)+1e-12; k=r/a; K=np.array([[0,-k[2],k[1]],[k[2],0,-k[0]],[-k[1],k[0],0]]); return np.eye(3)+np.sin(a)*K+(1-np.cos(a))*K@K
ec=[B[slice(*ict.V[k])][:770].mean(0) for k in('eyeR','eyeL')]
def sph(b,k):
    E=b[slice(*ict.V[k])][:770]; s=np.linalg.lstsq(np.c_[2*E,np.ones(len(E))],(E**2).sum(1),rcond=None)[0]; return s[:3],np.sqrt(s[3]+s[:3]@s[:3])
class Cam:
    def __init__(s,dist): s.d=dist
    def proj(s,V,p):            # p: rx ry rz, cx cy (px), scale px/cm at the pivot
        X=(V-[0,0,9.])@rot(p[:3]).T; z=s.d/(s.d-X[:,2]); return np.c_[p[3]+p[5]*X[:,0]*z,p[4]-p[5]*X[:,1]*z]
def shape(x,idx=slice(None)): return Bs[idx]+np.tensordot(x[6:6+NID],IDS[:,idx],1)+np.tensordot(x[6+NID:6+NID+NE],EX[:,idx],1)
def seg(P,q):                   # closest point on polyline: (i,t,normal)
    a=P[:-1];d=np.diff(P,axis=0);t=np.clip(((q-a)*d).sum(1)/np.maximum((d*d).sum(1),1e-9),0,1);c=a+d*t[:,None];i=((c-q)**2).sum(1).argmin();n=np.array([-d[i][1],d[i][0]]);return i,t[i],n/max(np.linalg.norm(n),1e-9)
def polyn(pts):
    p=np.array(pts,float)[:,:2]; t=np.gradient(p,axis=0); n=np.c_[t[:,1],-t[:,0]]; return n/np.linalg.norm(n,axis=1)[:,None]
def contour(V,p,cam):
    vn=ict.vnormals(V[:9409],tri); R=rot(p[:3]); X=(V[:9409]-[0,0,9.])@R.T; N=vn@R.T; e2=N@np.array([0,0,1.])-(N*X).sum(1)/cam.d; return X,N,e2
ED=np.unique(np.sort(e,axis=1),axis=0)
def corr(x,cam,hold=True):
    V=shape(x); p=x[:6]; P=cam.proj(V,p); out=[]        # (label,ia,ib,t,target,normal or None,weight)
    for n,ch in cR.items():
        for k,q in enumerate(C[n]):
            q=np.array(q,float); i,t,nn=seg(P[ch],q); out.append((n,k,ch[i],ch[i+1],t,q,nn,WT[n]))
    for l,q in CORN: out.append(('corner',l,LM[l],LM[l],0.,np.array(q,float),None,.8))
    for n,v in PV.items(): out.append((n,0,v,v,0.,np.array(PT[n],float),None,.45 if n in('nosR','nosL') else .8))
    for n,s in(('aleR',-1),('aleL',1)): v=ale(P,s); out.append((n,0,v,v,0.,np.array(PT[n],float),np.array([1.,0]),1 if s<0 else .6))
    X,N,fz=contour(V,p,cam); c=ED[(fz[ED[:,0]]>0)!=(fz[ED[:,1]]>0)]; c=c[(X[c[:,0],1]<9)&(X[c[:,0],2]>-9)]; t=fz[c[:,0]]/(fz[c[:,0]]-fz[c[:,1]]); cp=P[c[:,0]]*(1-t)[:,None]+P[c[:,1]]*t[:,None]; cn=N[c[:,0]]*(1-t)[:,None]+N[c[:,1]]*t[:,None]; cn=np.c_[cn[:,0],-cn[:,1]]; cn/=np.linalg.norm(cn,axis=1)[:,None]
    bb=B[c[:,0]]; tm=(np.abs(bb[:,0])<.95)&(bb[:,2]>11.)&(np.abs(bb[:,1])<1.3)
    for n,pts in SIL.items():
        nn=polyn(pts); o=np.array([505,400.]); bad=1e4*(~tm if n=='tip' else tm)
        for k,q in enumerate(pts):
            nq=nn[k]*np.sign(nn[k]@(np.array(q[:2])-o)); qq=np.array(q[:2],float); d=np.linalg.norm(cp-qq,axis=1)+(120 if n=='tip' else 400)*np.maximum(0,.75-cn@nq)+bad; i=d.argmin(); out.append((n,k,c[i,0],c[i,1],t[i],qq,nq,q[2]))
    return out
def resid(x,co,cam,used=lambda c:True):
    ia=np.array([c[2] for c in co]);ib=np.array([c[3] for c in co]);t=np.array([c[4] for c in co])[:,None]; V=shape(x,ia)*(1-t)+shape(x,ib)*t; P=cam.proj(V,x[:6]); r=[]
    for c,pp in zip(co,P): d=pp-c[5]; r.append((d if c[6] is None else np.array([d@c[6]])))
    return r
def solve(dist,lam=1.0,sig=1.6,it=14,exlam=3.,verbose=True):
    cam=Cam(dist); x=np.zeros(6+NID+NE); x[3:6]=[505,330,55]; r0=np.array([0,0,0,0,0,0.])
    eyeR=IDS[:,slice(*ict.V['eyeR'])][:,:770].mean(1); eyeL=IDS[:,slice(*ict.V['eyeL'])][:,:770].mean(1); bR=Bs[slice(*ict.V['eyeR'])][:770].mean(0); bL=Bs[slice(*ict.V['eyeL'])][:770].mean(0)
    for k in range(it):
        nid=6 if k<2 else 0; co=corr(x,cam); use=[c for c in co if (c[0],c[1]) not in HOLD]; w=[c[7] for c in use]
        def f(y):
            r=resid(y,use,cam); o=[np.asarray(a)*b/sig for a,b in zip(r,w)]
            ey=np.stack([bR+y[6:6+NID]@eyeR,bL+y[6:6+NID]@eyeL]); E=cam.proj(ey,y[:6])-[PT['irisR'],PT['irisL']]
            return np.concatenate(o+[E.ravel()*.5/sig, y[6:6+NID]*lam, y[6+NID:]*exlam, [y[0]*22,y[2]*22,y[1]*8]])
        fr=np.zeros(len(x),bool); fr[:6]=1
        if k>=2: fr[:]=1
        g=lambda z:f(np.where(fr,np.put_along_axis(b:=x.copy(),np.where(fr)[0],z,0) or b,x))
        s=least_squares(g,x[fr],loss='soft_l1' if k>4 else 'linear',max_nfev=6); x[fr]=s.x
    co=corr(x,cam); r=resid(x,co,cam); return x,cam,co,r
REG=dict(eyes=('lidUR','lidUL','lidLR','lidLL'),brows=('browR','browL'),mouth=('lipUO','lipLO','lipUI','lipLI'),nose=('sub','tip','baseR','baseL','aleR','aleL'),cheeks=('left','right'),jaw=('jaw',))
def report(x,co,r):
    s=x[5]; mm=np.array([np.linalg.norm(a)/s*10 for a in r]); lab=[c[0] for c in co]; h=np.array([(c[0],c[1]) in HOLD for c in co]); o=[]
    for g,n in REG.items(): i=np.array([l in n for l in lab])&~h; o.append(f'{g} {mm[i].mean():.2f}/{mm[i].max():.2f}')
    i=np.array([l=='corner' for l in lab]); o.append(f'corners {mm[i].mean():.2f}/{mm[i].max():.2f}'); return ' '.join(o)+f' | HELD {mm[h].mean():.2f}/{mm[h].max():.2f}'

def rbf(src,dst,sg_,lam): 
    phi=lambda a,b:np.exp(-((a[:,None]-b[None])**2).sum(-1)/(2*sg_**2)); W=np.linalg.solve(phi(src,src)+lam*np.eye(len(src)),dst); return lambda P:np.concatenate([phi(p,src)@W for p in np.array_split(P,1+len(P)//4000)])
def residual_warp(x,cam,rounds=5,skip=('browR','browL')):
    '''local corrections, symmetrised: applied to points of the identity+expression base'''
    V0=shape(x); V=V0.copy(); Ex=np.tensordot(x[6+NID:],EX,1); fs=[]; R=rot(x[:3])
    def corrV(V):
        global shape
        old=shape
        try:
            shape=lambda y,idx=slice(None):V[idx]; return corr(x,cam),None
        finally: shape=old
    for k in range(rounds):
        co,_=corrV(V); ia=np.array([c[2] for c in co]);ib=np.array([c[3] for c in co]);t=np.array([c[4] for c in co])[:,None]; X=(V-Ex)[ia]*(1-t)+(V-Ex)[ib]*t; P=cam.proj(V,x[:6]); pp=P[ia]*(1-t)+P[ib]*t; src=[];dst=[]
        for c,p,y in zip(co,pp,X):
            if c[0] in skip or (c[0],c[1]) in HOLD: continue
            d=(pp0:=p-c[5]) if c[6] is None else ((p-c[5])@c[6])*c[6]; w=min(1,c[7]*1.2); s3=-np.array([d[0],-d[1],0])/x[5]*w@R; src+= [y,y*sg]; dst+=[s3,s3*sg]
        s_,scale,lam=np.array(src),(2.2 if k<2 else .75),(1.5 if k<2 else .8); f=rbf(s_,np.array(dst),scale,lam); V=V+f(V-Ex); fs.append((s_,np.array(dst),scale,lam))
    co,_=corrV(V); ia=np.array([c[2] for c in co]);ib=np.array([c[3] for c in co]);t=np.array([c[4] for c in co])[:,None]; P=cam.proj(V[ia]*(1-t)+V[ib]*t,x[:6]); r=[(p-c[5]) if c[6] is None else np.array([(p-c[5])@c[6]]) for c,p in zip(co,P)]
    return V,fs,co,r
if __name__=='__main__':
    x,cam,co,r=solve(127,1.,4.,it=9); print('scale %.1f'%x[5],'pose',np.degrees(x[:3]).round(1),'|w| max',np.abs(x[6:6+NID]).max().round(2),'\n  ident',report(x,co,r)); V,fs,co,r=residual_warp(x,cam); print('   +warp',report(x,co,r)); print({c[0]:np.round(a/x[5]*10,1).tolist() for c,a in zip(co,r) if c[0] in REG['nose']})
    np.savez(S+'best.npz',x=x,V=V,ids=x[6:6+NID],nose=NOSE,**{f'{k}{i}':v for i,f in enumerate(fs) for k,v in zip('sdgl',f)}); print('ex',dict(zip(EXN,x[6+NID:].round(2).tolist())))
    o={'ids':x[6:6+NID].astype('f4'),'nose':np.float64(NOSE)}
    for k,(a,b,g,l) in enumerate(fs): o[f's{k}']=a.astype('f4'); o[f'd{k}']=b.astype('f4'); o[f'p{k}']=np.array([g,l],'f4')
    np.savez_compressed(os.environ.get('HER',H+'../her.npz'),**o)
