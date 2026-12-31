"""The mesh lines that follow lids, lips and brows."""
import os,sys; H=os.path.dirname(os.path.abspath(__file__))+'/'; REF=H+'../../../work/reference/'; OUT=os.environ.get('FIT_OUT',H+'../../../work/fit/'); os.makedirs(OUT,exist_ok=True); sys.path[:0]=[H,H+'..']
import sys,numpy as np; pass; import ict
from scipy.sparse import coo_matrix; from scipy.sparse.csgraph import dijkstra
D=ict.load(); B=D['base']; LM=D['lm']; q=D['q'][:9230]
e=np.concatenate([q[:,[j,(j+1)%4]] for j in range(4)]); e=e[(e>=0).all(1)]
w=np.linalg.norm(B[e[:,0]]-B[e[:,1]],axis=1); G=coo_matrix((w,e.T),shape=(9409,)*2).tocsr()
def path(ids):
    o=[ids[0]]
    for a,b in zip(ids,ids[1:]):
        d,p=dijkstra(G,directed=False,indices=a,return_predecessors=True); r=[b]
        while r[-1]!=a: r.append(p[r[-1]])
        o+=r[::-1][1:]
    return np.array(o)
L=lambda *i:[LM[k] for k in i]
if __name__=='__main__':
    print(B[LM].round(2).tolist())
    for n,i in dict(lidUR=(36,37,38,39),lidLR=(36,41,40,39),lipUO=(48,49,50,51,52,53,54),lipUI=(60,61,62,63,64)).items():
        p=path(L(*i)); print(n,len(p),B[p].round(2).tolist())
