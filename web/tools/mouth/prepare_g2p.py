"""Step 1 of the pronouncer: align CMUdict letters with sounds, mark where British and American part ways.
usage: prepare_g2p.py <work dir>   with cmudict.dict, britfone.csv and subtlex.json in it
writes cmu.json, dia.json, brit.json. Then train_g2p.py, export_model.py, pack_g2p.mjs, measure_g2p.mjs."""
import re,json,collections,math,os,sys
os.chdir(sys.argv[1])
W=collections.OrderedDict()
for l in open('cmudict.dict',encoding='utf8'):
    l=re.sub(r' #.*','',l.strip())
    if not l: continue
    w,*p=l.split(' '); w=re.sub(r'\(\d+\)$','',w)
    if not re.fullmatch(r"[a-z']+",w): continue
    W.setdefault(w,[]).append(p)
print(len(W))
words=[(re.sub("'",'',w),p) for w,ps in W.items() for p in ps if re.sub("'",'',w)]
strip=lambda p:p.rstrip('012')
V=set('AA AE AH AO AW AY EH ER EY IH IY OW OY UH UW'.split())
# EM: letter -> 0,1,2 phones (3 for none)
def ok2(a,b): return (a,b) in {('K','S'),('G','Z'),('K','SH'),('G','ZH'),('Y','UW'),('Y','UH'),('Y','ER'),('W','AH'),('W','AA'),('W','AY'),('W','IH'),('AH','L'),('AH','M'),('AH','N'),('T','S'),('IY','Z'),('EH','S'),('EH','L'),('EH','M'),('EH','N'),('Y','AH'),('AH','R')}
prob=collections.defaultdict(lambda:1e-3)
LV=set('aeiouy')
def cand(w,p):
    n,m=len(w),len(p); return n,m
def init(l,ph):
    if ph==(): return .1
    if len(ph)==2: return .01
    return .1 if (l in LV)==(ph[0] in V) else .002
def viterbi(w,p,P,soft=False):
    n,m=len(w),len(p); INF=-1e9
    S=[[INF]*(m+1) for _ in range(n+1)]; B=[[0]*(m+1) for _ in range(n+1)]; S[0][0]=0
    for i in range(n):
        for j in range(max(0,m-2*(n-i)),min(m,2*i)+1):
            s=S[i][j]
            if s<=INF/2: continue
            for k in (0,1,2):
                if j+k>m: break
                ph=tuple(p[j:j+k])
                if k==2 and not ok2(*ph): continue
                q=P(w[i],ph)
                if q<=0: continue
                v=s+math.log(q)
                if v>S[i+1][j+k]: S[i+1][j+k]=v;B[i+1][j+k]=k
    if S[n][m]<=INF/2: return None
    o=[];j=m
    for i in range(n,0,-1): k=B[i][j];o.append((j-k,j));j-=k
    return S[n][m],o[::-1]
P=init
for it in range(6):
    C=collections.defaultdict(collections.Counter); bad=0
    for w,p in words[::1 if it>3 else 5]:
        q=[strip(x) for x in p]; r=viterbi(w,q,P)
        if not r: bad+=1; continue
        for c,(a,b) in zip(w,r[1]): C[c][tuple(q[a:b])]+=1
    T={c:sum(v.values()) for c,v in C.items()}
    P=lambda l,ph,C=C,T=T: (C[l][ph]+.01)/(T[l]+1)
    print(it,bad)
A={}
for w,ps in W.items():
    x=re.sub("'",'',w)
    if not x: continue
    for p in ps:
        r=viterbi(x,[strip(q) for q in p],P)
        if r and r[0]/len(x)>-5.5: A.setdefault(w,[]).append([p[a:b] for a,b in r[1]])
st=strip
V=set('AA AE AH AO AW AY EH ER EY IH IY OW OY UH UW'.split())
I2A={'ɐ':'AH','ɑː':'AA','æ':'AE','ɒ':'OH','ɔː':'AO','aʊ':'AW','əʊ':'OW','aɪ':'AY','ə':'AH','ɛ':'EH','ɛə':'EH AH','eə':'EH AH','ɛː':'EH AH','ɜː':'ER','eɪ':'EY','ɪ':'IH','iː':'IY','i':'IY','ɪə':'IH AH','ɔɪ':'OY','ʊ':'UH','uː':'UW','u':'UW','ʊə':'AO',
 'p':'P','b':'B','t':'T','d':'D','k':'K','ɡ':'G','g':'G','m':'M','n':'N','ŋ':'NG','f':'F','v':'V','θ':'TH','ð':'DH','s':'S','z':'Z','ʃ':'SH','ʒ':'ZH','tʃ':'CH','dʒ':'JH','h':'HH','l':'L','ɹ':'R','w':'W','j':'Y','m̩':'AH M','n̩':'AH N','l̩':'AH L','ɫ':'L'}
BF={};unk=collections.Counter()
for l in open('britfone.csv',encoding='utf8'):
    if ', ' not in l: continue
    w,p=l.strip().split(', ',1); w=re.sub(r'\(\d+\)','',w).lower(); o=[]
    if '_' in w: continue
    for x in p.split():
        s='1' if 'ˈ' in x else '2' if 'ˌ' in x else '0'; x=x.replace('ˈ','').replace('ˌ','')
        if x not in I2A: unk[x]+=1; o=None; break
        q=I2A[x].split(); o+= [q[0]+(s if q[0] in V or q[0]=='OH' else '')]+[y+('0' if y in V else '') for y in q[1:]]
    if o: BF.setdefault(w,[]).append(o)
print(len(BF),unk.most_common(12))
BATH=re.compile(r"^(?:|.*?(?:grand|god|step|be|un|sur|out|over|re|ad|en|tele|photo|auto|para|by|en|hour|wine|fibre|bird|foot|cross|bath|sea|under|every|wood|wit|mid|fore|after|bio|epi|mono|broad|new|fore|ship|out))(ask|bask|flask|mask|task|cask|casket|basket|rascal|class(?!ic|if)|glass|grass|pass(?!eng|ion|iv|ag|at|er)|brass|last|past(?!a|e|i|o|r)|fast|vast|mast|cast|blast|master|plaster|disaster|nasty|castle|ghastly|path(?!e|o)|bath|after|craft|draft|daft|shaft|raft|aft|staff|giraffe|laugh|half|calf|halve|calve|aunt|dance|chance|france|advance|glance|lance(?!lot|r)|prance|trance|stance|enhance|answer|grant|plant(?!ag)|slant|chant|can't|shan't|branch|ranch|avalanche|command|demand|remand|example|sample|rather|father|lather|slander|chancel|advantage|vantage|graph(?!i))")
def dia(w,al):
    x=re.sub("'",'',w); fl=[(i,k) for i,g in enumerate(al) for k in range(len(g))]
    seq=[al[i][k] for i,k in fl]; out=[list(g) for g in al]
    bf=BF.get(w)
    bset=set(st(q) for b in (bf or []) for q in b)
    for n,(i,k) in enumerate(fl):
        p=seq[n]; b=st(p); s=p[len(b):]; nx=st(seq[n+1]) if n+1<len(seq) else ''; pv=st(seq[n-1]) if n else ''
        nv=st(seq[n+2]) in V if n+2<len(seq) else False; c=x[i]; r=x[i+1:i+3]
        new=b
        if b=='AA':
            if nx=='R' and not nv: pass
            elif c=='o' and not r.startswith('u'): new='OH'
            elif c=='a' and (x[max(0,i-1):i]=='w' or x[max(0,i-2):i] in('wh','qu')): new='OH'
            if new=='OH' and bf and 'OH' not in bset and 'AA' in bset: new='AA'
            if new=='AA' and bf and 'OH' in bset and 'AA' not in bset: new='OH'
            if new=='AA' and nx!='R' and (c=='a' and re.match(r'u|w|ll|lk|lt|ld|ls',x[i+1:]) or c=='o' and r=='ug') and not (bf and 'AO' not in bset): new='QA'
        elif b=='AO' and not (nx=='R' and not nv):
            if nx=='R': 
                if bf and 'OH' in bset and 'AO' not in bset: new='OQ'
            elif c=='o' and r[:1] not in('u','a') : new='OQ'
            if bf and 'OH' in bset and 'AO' not in bset: new='OQ'
            if bf and new=='OQ' and 'OH' not in bset and 'AO' in bset: new='AO'
        elif b=='AE' and c in 'au':
            if bf: new='BA' if ('AA' in bset and 'AE' not in bset) else 'AE'
            elif BATH.match(w): new='BA'
        elif b=='EH' and nx=='R' and nv and c=='a':
            if bf: new='AR' if ('AE' in bset and 'EH' not in bset) else 'EH'
            elif r=='rr': new='AR'
            if new=='EH' and s=='1': new='SQ'
        elif b=='ER' and s=='1' and nx in V and re.match(r'(ou?|u)rr?[aeiouy]',x[i-1:] if x[i]=='r' or (x[i-1:i] in 'ou' and x[i]=='u') else x[i:]) and (not bf or 'AH' in bset and 'ER' not in bset): new='HR'
        elif b=='UW' and c in 'ue' and pv in('T','D','N') and (k==0) and x[i:i+2] not in('oo','ou'): new='YU'
        out[i][k]=new+s
    return out
D={}
for w,als in A.items(): D[w]=[dia(w,a) for a in als]
US={'OH':'AA','OQ':'AO','BA':'AE','AR':'EH','HR':'ER','YU':'UW','QA':'AA','SQ':'EH'}
json.dump({w:[[' '.join(g) for g in a] for a in v] for w,v in D.items()},open('dia.json','w'))
json.dump({w:[' '.join(a) for a in v] for w,v in W.items()},open('cmu.json','w'))
json.dump({w:[' '.join(a) for a in v] for w,v in BF.items()},open('brit.json','w'))
