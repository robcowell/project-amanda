"""Is the picture round? Circle against ellipse on the irises."""
import os,sys; H=os.path.dirname(os.path.abspath(__file__))+'/'; REF=H+'../../../work/reference/'; OUT=os.environ.get('FIT_OUT',H+'../../../work/fit/'); os.makedirs(OUT,exist_ok=True); sys.path[:0]=[H,H+'..']
import cv2,numpy as np
from scipy.optimize import least_squares
a=cv2.imread(REF+'rob-unreal-face.png').astype(float)
g=cv2.GaussianBlur(a.mean(2),(0,0),1.2).astype('f4')
sub=lambda x,y: cv2.remap(g,np.float32([[x]]),np.float32([[y]]),1)[0,0]
for name,cx,cy in(('left',332,199),('right',678,200)):
    pts=[]
    for th in list(range(-20,65,5))+list(range(65,115,5))+list(range(115,200,5)):
        t=np.radians(th); r=np.arange(22,40,.5); v=np.array([sub(cx+np.cos(t)*k,cy+np.sin(t)*k) for k in r]); d=np.gradient(v); i=d.argmax()
        if d[i]>1.5: pts.append((cx+np.cos(t)*r[i],cy+np.sin(t)*r[i],th))
    q=np.array(pts)[:,:2]
    f=lambda s:np.sqrt(((q[:,0]-s[0])/s[2])**2+((q[:,1]-s[1])/s[3])**2)-1
    for lab,fun,x0 in (('ellipse',f,[cx,cy,30,30]),('circle',lambda s:f([s[0],s[1],s[2],s[2]]),[cx,cy,30])):
        s=least_squares(fun,x0,loss='soft_l1',f_scale=.03); print(name,lab,s.x.round(1),'rx/ry',round(s.x[2]/s.x[-1],3),len(q),'rms px',round(float(np.sqrt((fun(s.x)**2).mean())*30),2))
