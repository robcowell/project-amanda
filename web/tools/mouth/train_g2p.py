"""Step 2: a 2-layer bidirectional GRU that gives each letter its sounds, trained quantised at the end.
usage: train_g2p.py <work dir> <hidden> <float epochs> <bits> <out.pt> <quantised epochs>     one thread; about 20 minutes for 96 hidden"""
import re,random,json,os,sys,math,time,collections,torch,torch.nn as nn,torch.nn.functional as F
os.chdir(sys.argv.pop(1))
US={'OH':'AA','OQ':'AO','BA':'AE','AR':'EH','HR':'ER','YU':'UW','QA':'AA','SQ':'EH'}
H=int(sys.argv[1]);EP=int(sys.argv[2]);BITS=int(sys.argv[3]);out=sys.argv[4];QE=int(sys.argv[5])
torch.set_num_threads(1);torch.manual_seed(1);random.seed(1)
J=lambda f:json.load(open(f))
W={w:[p.split() for p in v] for w,v in J('cmu.json').items()}; D={w:[[g.split() for g in a] for a in v] for w,v in J('dia.json').items()}; BF=J('brit.json')
fr=[x['word'].lower() for x in json.load(open('subtlex.json'))]
common=set(fr[:12000]); 
clean=lambda w:re.sub("'",'',w)
elig=[w for w in D if w not in common and w not in BF and "'" not in w and len(w)>2]
held=set(random.Random(7).sample(sorted(elig),6000)); json.dump(sorted(held),open('held.json','w'))
hc={clean(w) for w in held}
cnt=collections.Counter(tuple(g) for d in D.values() for a in d for g in a); cls=[c for c,n in cnt.most_common() if n>=12]; ci={c:i for i,c in enumerate(cls)}
print(len(cls),'classes')
c2=set(fr[:30000])
def enc(w): return [ord(c)-96 for c in clean(w)]
train=[]
for w,v in D.items():
    if clean(w) in hc: continue
    vs=[[ci[tuple(g)] for g in a] for a in v if all(tuple(g) in ci for g in a)]
    if vs: train.append((enc(w),vs,2. if w in c2 else 1.))
print(len(train))
class M(nn.Module):
    def __init__(s):
        super().__init__(); s.e=nn.Embedding(28,24); s.g1=nn.GRU(24,H,batch_first=True,bidirectional=True); s.g2=nn.GRU(2*H,H,batch_first=True,bidirectional=True); s.o=nn.Linear(2*H,len(cls)); s.d=nn.Dropout(.1)
    def forward(s,x,L):
        if min(L)==max(L): return s.o(s.d(s.g2(s.d(s.g1(s.d(s.e(x)))[0]))[0]))
        P=nn.utils.rnn.pack_padded_sequence; U=nn.utils.rnn.pad_packed_sequence
        h=s.d(s.e(x)); h=P(h,L,batch_first=True,enforce_sorted=False); h,_=s.g1(h); h=U(h,batch_first=True)[0]; h=P(s.d(h),L,batch_first=True,enforce_sorted=False); h,_=s.g2(h); h=U(h,batch_first=True)[0]; return s.o(s.d(h))
m=M(); print(sum(p.numel() for p in m.parameters()),'params')
opt=torch.optim.AdamW(m.parameters(),lr=4e-3,weight_decay=1e-4)
def quant(p,bits):
    # one scale per row (last-dim groups); biases at 8 bits
    b=bits if p.dim()>1 else 8; n=2**(b-1)-1
    if p.dim()>1:
        s=p.abs().amax(1,keepdim=True)/n; s2=p.pow(2).mean(1,keepdim=True).sqrt()*{3:2.2,4:2.9,5:3.6,6:4.2}.get(b,9)/n; s=torch.minimum(s,s2)
    else: s=p.abs().max()/n
    s=s.clamp(min=1e-8); return (p/s).round().clamp(-n,n)*s
byL={}
for i,t in enumerate(train): byL.setdefault(len(t[0]),[]).append(i)
def batchify(bs=384):
    b=[]
    for L,ix in byL.items(): random.shuffle(ix); b+=[ix[i:i+bs] for i in range(0,len(ix),bs)]
    random.shuffle(b); return b
ST0=lambda p:p.rstrip('012')
def us(p): 
    b=ST0(p); return US.get(b,b)+p[len(b):]
def decode(logits,n):
    lp=logits[:n].log_softmax(-1); k=lp.argmax(-1).tolist(); seq=[cls[i] for i in k]; pr=[i for i,g in enumerate(seq) if any(q.endswith('1') for q in g)]
    if len(pr)>1:
        best=max(pr,key=lambda i:lp[i,k[i]].item()); seq=[tuple(q.replace('1','2') for q in g) if i in pr and i!=best else g for i,g in enumerate(seq)]
    elif not pr:
        c=[(lp[i,j].item()-lp[i,k[i]].item(),i,j) for i in range(n) for j,g in enumerate(cls) if any(q.endswith('1') for q in g) and any(q[-1] in '012' for q in seq[i])]
        if c: _,i,j=max(c); seq[i]=cls[j]
    return [q for g in seq for q in g]
def evaluate(ws):
    m.eval(); A=B=PE=PN=0
    with torch.no_grad():
        for i in range(0,len(ws),512):
            w=ws[i:i+512]; L=[len(clean(x)) for x in w]; X=torch.zeros(len(w),max(L),dtype=torch.long)
            for r,x in enumerate(w): X[r,:L[r]]=torch.tensor(enc(x))
            Y=m(X,L)
            for r,x in enumerate(w):
                q=[us(p) for p in decode(Y[r],L[r])]; ref=W[x]; A+=q in ref; q0=[ST0(p) for p in q]; r0=[[ST0(p) for p in v] for v in ref]; B+=q0 in r0
                e=min((ed(q0,v),len(v)) for v in r0); PE+=e[0];PN+=e[1]
    m.train(); return A/len(ws),B/len(ws),PE/PN
def ed(a,b):
    d=list(range(len(b)+1))
    for i,x in enumerate(a):
        p=d[0];d[0]=i+1
        for j,y in enumerate(b): p,d[j+1]=d[j+1],min(d[j+1]+1,d[j]+1,p+(x!=y))
    return d[-1]
H_=sorted(held); T=EP+QE; steps=len(batchify())*T; st=0; t0=time.time()
for ep in range(T):
    q=ep>=EP
    for b in batchify():
        st+=1; f=st/steps; lr=6e-3*min(1,st/400)*(.5*(1+math.cos(math.pi*f))*.98+.02)
        for g in opt.param_groups: g['lr']=lr
        L=[len(train[k][0]) for k in b]; X=torch.zeros(len(b),max(L),dtype=torch.long); Y=torch.full((len(b),max(L)),-100); w=torch.tensor([train[k][2] for k in b])
        for r,k in enumerate(b):
            e,vs,_=train[k]; X[r,:L[r]]=torch.tensor(e); Y[r,:L[r]]=torch.tensor(vs[0] if len(vs)==1 or random.random()<.7 else random.choice(vs))
        if q:
            keep=[p.data for p in m.parameters()]
            for p in m.parameters(): p.data=quant(p.data,BITS)
        lo=F.cross_entropy(m(X,L).transpose(1,2),Y,ignore_index=-100,reduction='none',label_smoothing=.05); lo=(lo.sum(1)*w).sum()/(w*torch.tensor(L)).sum()
        opt.zero_grad(); lo.backward(); nn.utils.clip_grad_norm_(m.parameters(),1.)
        if q:
            for p,k in zip(m.parameters(),keep): p.data=k
        opt.step()
    if ep%3==2 or ep==T-1:
        if q:
            keep=[p.data for p in m.parameters()]
            for p in m.parameters(): p.data=quant(p.data,BITS)
        print(ep,round(lo.item(),3),'word+stress %.3f word %.3f per %.4f'%evaluate(H_[:2000] if ep<T-1 else H_),int(time.time()-t0),flush=True)
        if q and ep<T-1:
            for p,k in zip(m.parameters(),keep): p.data=k
torch.save({'sd':{k:v.clone() for k,v in m.state_dict().items()},'cls':cls,'H':H},out)
