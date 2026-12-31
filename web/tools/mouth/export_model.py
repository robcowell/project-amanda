"""Quantised letter-to-sound network (from train_g2p.py) -> JSON of printable strings. usage: export_model.py model.pt bits out.json"""
import sys,json,math,torch
ck=torch.load(sys.argv[1],weights_only=False); sd=ck['sd']; bits=int(sys.argv[2]); n=2**(bits-1)-1
A='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
two=lambda v:A[v>>6]+A[v&63]
W='';SC='';B=''
order=['e.weight']+[f'{g}.{k}_l0{d}' for g in('g1','g2') for d in('','_reverse') for k in('weight_ih','weight_hh')]+['o.weight']
bias=[f'{g}.{k}_l0{d}' for g in('g1','g2') for d in('','_reverse') for k in('bias_ih','bias_hh')]+['o.bias']
for k in order:
    for row in sd[k].double():
        a=row.abs(); nz=a[a>1e-9]
        if len(nz)==0: SC+=two(0); W+=A[n]*len(row); continue
        # rows are already multiples of one step: recover it as the scale that makes every weight an integer <= n
        best=None
        for m in range(1,n+1):
            s=float(a.max())/m; q=(row/s).round(); e=float(((row/s)-q).abs().max())
            if e<2e-3: best=(s,q); break
        if best is None: s=float(a.max())/n; best=(s,(row/s).round())
        s,q=best; v=max(1,min(4095,round((math.log2(s)+14)*4095/16))); SC+=two(v); W+=''.join(A[int(x)+n] for x in q)
for k in bias:
    for x in sd[k].double(): B+=two(max(0,min(4095,round((float(x)+4)*512))))
json.dump({'H':ck['H'],'E':sd['e.weight'].shape[1],'n':n,'cls':[' '.join(c) for c in ck['cls']],'w':W,'s':SC,'b':B},open(sys.argv[3],'w'))
print(len(W),len(SC),len(B))
