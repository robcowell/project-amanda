// Shaders for what is seen. Everything ends in amFinish() from light.js.
import * as THREE from 'three';
import { LIGHT_GLSL, lightUniforms } from './light.js';

export const POSE = /* glsl */`
uniform sampler2D tBase,tDelta,tNormal,tLight; uniform vec3 uPivot,uRotV;
vec3 rotv(vec3 v, vec3 aa){ float a=length(aa); if(a<1e-6) return v; vec3 k=aa/a; return v*cos(a)+cross(k,v)*sin(a)+k*dot(k,v)*(1.-cos(a)); }
float neckW(vec3 p){ return smoothstep(-15.,-6.5,p.y+.5*(p.z-2.)); }
ivec2 at(float v){ int i=int(v+.5); return ivec2(i&255,i>>8); }
vec3 posed(vec3 p, float w){ return uPivot+rotv(p-uPivot,uRotV*w); }
`;
const NOISE = /* glsl */`
float h31(vec3 p){ p=fract(p*.3183099+vec3(.71,.113,.419)); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float vn(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
`;
export const ENGRAVE = /* glsl */`
uniform float uEngr;
float stripe(float c, float duty){ float fw=max(fwidth(c),1e-4), d=abs(fract(c)-.5), l=clamp((duty*.5-d)/fw+.5,0.,1.); return mix(l,duty,smoothstep(.42,.85,fw)); }
vec3 engrave(vec3 rest, float lum, vec3 tint, float amount){              // steel engraving: the line thickens where the light goes
  float tone=1.-smoothstep(.16,1.02,lum); float c=(rest.y*.98+rest.z*.40+rest.x*.10+.10*sin(rest.x*.42+rest.y*.25))*3.4; float l=stripe(c,.05+.62*pow(tone,1.15));
  float c2=(rest.y*.80-rest.x*.62+rest.z*.15)*3.4; l=max(l,stripe(c2,clamp((tone-.70)*1.6,0.,.45))*.9); vec3 paper=vec3(.93,.915,.885); return mix(mix(paper,tint,amount),vec3(.085,.10,.17),l); }
`;
export const MOUTH = /* glsl */`
uniform float uMouU[9],uMouL[9]; uniform float uMouW;
float mouthLight(vec3 p){                       // how much of the room gets past the lips to a place in the mouth: less behind the upper lip, in the corners and further back
  float f=clamp((p.x+3.2)/.8,0.,7.999); int i=int(f); float t=f-float(i); float u=mix(uMouU[i],uMouU[i+1],t),l=mix(uMouL[i],uMouL[i+1],t); float d=clamp((p.z-5.8)/4.8,0.,1.);
  float v=mix(.38,1.,smoothstep(-.04,.42,u-p.y))*mix(.70,1.,smoothstep(-.10,.28,p.y-l)); v*=mix(.36,1.,1.-smoothstep(.42,1.10,abs(p.x-.05)/max(uMouW,.6))); return v*mix(.03,1.,d*d*mix(d,1.,.35))*mix(.42,1.,smoothstep(0.,.75,u-l)); }
float toothLight(vec3 p){                       // the front teeth stand in the room's light: only the lip's own shadow on them, and the corners of the mouth
  float f=clamp((p.x+3.2)/.8,0.,7.999); int i=int(f); float t=f-float(i); float u=mix(uMouU[i],uMouU[i+1],t),l=mix(uMouL[i],uMouL[i+1],t),g=max(u-l,0.);
  float v=mix(.60,1.,smoothstep(-.03,.05+.30*min(g,.5),u-p.y))*mix(.84,1.,smoothstep(-.08,.14,p.y-l)); return v*mix(.10,1.,1.-smoothstep(.36,.86,abs(p.x-.03)/max(uMouW,.6))); }
`;
const SPEC = /* glsl */`
float envF(float nv, float rough, float f0){ vec4 r=rough*vec4(-1.,-.0275,-.572,.022)+vec4(1.,.0425,1.04,-.04); float a=min(r.x*r.x,exp2(-9.28*nv))*r.x+r.y; vec2 ab=vec2(-1.04,1.04)*a+r.zw; return f0*ab.x+ab.y; }
`;

export function skinMaterial(shared, tex) {
  return new THREE.ShaderMaterial({ uniforms: { ...lightUniforms, ...shared, tCol: { value: tex.col }, tNrm: { value: tex.nrm }, tCol2: { value: tex.col2 }, tPore: { value: tex.pore }, uFlush: { value: 0 }, uBrow: { value: new THREE.Vector4() }, uHairOcc: { value: null }, uHairCentre: { value: new THREE.Vector3() }, uHairOn: { value: 0 }, uFold: { value: new THREE.Vector4() }, uDebug: { value: 0 } },
    vertexShader: POSE + /* glsl */`attribute float vid,part,scalp; varying vec2 vUv; varying vec3 vN,vW,vR; varying vec4 vL; varying float vPart,vT,vSc;
    void main(){ ivec2 q=at(vid); vec3 b=texelFetch(tBase,q,0).xyz; vec4 d=texelFetch(tDelta,q,0),n=texelFetch(tNormal,q,0); vL=texelFetch(tLight,q,0); vec3 p=b+d.xyz; float w=neckW(b); vW=posed(p,w); vN=rotv(n.xyz,uRotV*w); vR=b; vT=n.w; vPart=part; vSc=scalp; vUv=uv; gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.); }`,
    fragmentShader: LIGHT_GLSL + POSE + SPEC + ENGRAVE + /* glsl */`
    varying vec2 vUv; varying vec3 vN,vW,vR; varying vec4 vL; varying float vPart,vT,vSc; uniform sampler2D tCol,tNrm,tCol2,tPore; uniform float uFlush,uDebug; uniform vec4 uBrow,uFold;
    float seg(vec2 p, vec2 a, vec2 b, float t0, inout vec3 best){ vec2 ab=b-a; float u=clamp(dot(p-a,ab)/dot(ab,ab),0.,1.); vec2 r=p-a-ab*u; float d=length(r); if(d<best.x) best=vec3(d,t0+u*.25,sign(ab.x*r.y-ab.y*r.x)); return d; } uniform sampler2D uHairOcc; uniform vec3 uHairCentre; uniform float uHairOn;
    vec3 hairShade(vec3 rest){ vec3 d=normalize(rest-uHairCentre); return texture2D(uHairOcc,vec2(atan(d.x,d.z)/6.2831853+.5,asin(clamp(d.y,-1.,1.))/3.1415927+.5)).rgb; }   // same map as src/hair: ambient left, key left
    vec3 groove(float d, float w){ float e=exp(-d*d/(w*w)); return vec3(2.*d/w*e,e,0.); }                                       // slope and depth across one crease
    vec3 creases(vec3 p){ if(p.z<4.||vUv.x>1.0025) return vec3(0.); float ax=abs(p.x),sd=step(0.,p.x); vec3 o=vec3(0.); vec3 q;     // xy slope, z darkness
      float up=max(uBrow.z*(1.-smoothstep(1.2,3.6,ax)),uBrow.w*(1.-smoothstep(3.8,5.8,ax))*.8);
      for(int i=0;i<3;i++){ float f=float(i); q=groove(p.y-(7.15+.78*f+.16*sin(p.x*(.62+.13*f)+f*1.9)+.05*sin(p.x*2.9+f*4.)),.085); float a=up*(1.-.22*f)*(.72+.28*sin(p.x*1.7+f*2.3)); o+=vec3(0.,q.x,q.y)*a; }
      float fr=mix(uBrow.y,uBrow.x,sd)*smoothstep(4.5,5.2,p.y)*(1.-smoothstep(6.2,7.3,p.y));
      q=groove(ax-(.46+.10*(p.y-5.8)+.05*sin(p.y*3.+sd)),.075); o+=vec3(q.x*sign(p.x),0.,q.y)*fr*mix(.8,1.,sd);
      float cr=mix(uFold.y,uFold.x,sd)*smoothstep(4.75,5.2,ax)*(1.-smoothstep(5.6,6.4,ax));
      for(int i=0;i<3;i++){ float k=float(i)-1.; q=groove(p.y-3.3-k*.40-(ax-4.9)*k*.30,.05); o+=vec3(0.,q.x,q.y)*cr*.62; }
      float sq=mix(uFold.y,uFold.x,sd); if(sq>.02){ float ux=(ax-3.05)/1.35, uy=2.02+.17*ux*ux-.05*ux; q=groove(p.y-uy,.085); float env=smoothstep(-1.15,-.55,ux)*(1.-smoothstep(.55,1.10,ux)); o+=vec3(0.,q.x*.60,q.y*.45)*sq*env; q=groove(p.y-uy-.30,.13); o-=vec3(0.,q.x*.40,0.)*sq*env; }          // cheeks push the lower lid into a soft roll with a crease under it
      float sm=mix(uFold.w,uFold.z,sd); if(sm>.01){ vec3 b=vec3(9.,0.,0.); vec2 m=vec2(ax,p.y); seg(m,vec2(1.50,-.35),vec2(2.15,-.95),0.,b); seg(m,vec2(2.15,-.95),vec2(2.80,-1.75),.25,b); seg(m,vec2(2.80,-1.75),vec2(3.25,-2.6),.5,b); seg(m,vec2(3.25,-2.6),vec2(3.35,-3.4),.75,b);
        q=groove(b.x*b.z,.13)*sm*smoothstep(0.,.10,b.y)*(1.-smoothstep(.62,1.,b.y)); o+=vec3(q.x*.62*sign(p.x),q.x*.70,q.y*.80)*.62; }                                  // from the nostril round the corner of the mouth
      return o; }
    void main(){
      vec3 N=normalize(vN), V=normalize(cameraPosition-vW); bool face=vUv.x<1.0025; 
      vec2 uvh=vec2(vUv.x-1.,vUv.y); vec3 px=dFdx(vW),py=dFdy(vW); vec2 ux=dFdx(vUv),uy=dFdy(vUv);
      vec4 alb=face?textureGrad(tCol,vUv,ux,uy):textureGrad(tCol2,uvh,ux,uy);
      vec4 nm=textureGrad(tNrm,vUv,ux,uy); 
      vec3 T=cross(py,N)*ux.x+cross(N,px)*uy.x, B=cross(py,N)*ux.y+cross(N,px)*uy.y; float im=inversesqrt(max(max(dot(T,T),dot(B,B)),1e-20));
      vec2 g=face?(nm.xy*2.-1.)*.3333:vec2(0.); float cav=face?nm.z:.85; float rmap=face?alb.a:.62;
      // compressed skin wrinkles, stretched skin goes smooth and pale
      float squash=clamp(-vT*1.6,0.,1.), stretch=clamp(vT*1.2,0.,1.); vec3 cz=creases(vR); vec2 mq=vec2(vR.x/2.7,(vR.y+3.3)/1.25); mq*=mq; float mouth=exp(-dot(mq,mq))*step(6.,vR.z); g*=1.+.9*squash*(1.-.85*mouth)-.4*stretch; N=normalize(N-rotv(vec3(cz.xy,0.),uRotV)*.20);
      vec3 Nd=normalize(N-(T*g.x+B*g.y)*im*.62), Ns=normalize(N-(T*g.x+B*g.y)*im);
      vec3 a=alb.rgb*alb.rgb; a*=vec3(1.)-vec3(.02,.16,.13)*(uFlush+squash*.35)+stretch*vec3(.02,.05,.05);
      float lipm=mouth*(1.-smoothstep(.50,.62,a.g/max(a.r,.01))); g*=1.-.45*lipm; Nd=normalize(N-(T*g.x+B*g.y)*im*.62); Ns=normalize(N-(T*g.x+B*g.y)*im*1.35);
      vec3 E0=max(amDiffuse(N),vec3(.02)); vec3 det=amDiffuse(Nd)/E0; vec3 wide=vec3(.45,.85,1.); vec3 irr=vL.rgb*mix(vec3(1.),det,wide);
      // light that went in and came out again warms the turn into shadow
      float occ=clamp(vL.a,0.,1.); irr*=mix(vec3(1.10,.93,.88),vec3(1.),smoothstep(.0,.75,occ)); irr*=mix(vec3(.80,.72,.70),vec3(1.),cav); irr*=1.-min(cz.z,1.)*vec3(.20,.27,.28);
      irr=mix(irr,vec3(dot(irr,vec3(.25,.55,.20))),smoothstep(-.15,.45,vSc)); occ=mix(occ,1.,smoothstep(-.15,.45,vSc)*.8); float lum=dot(irr,vec3(.3,.5,.2)); irr*=mix(vec3(1.08,.98,.94),vec3(1.),smoothstep(.05,.62,lum)); irr+=vec3(.040,.030,.026)+vec3(.075,.020,.013)*(1.-occ)*(1.-occ)*smoothstep(0.,4.,vR.z);   // skin and cloth throw warm light into shadow
      float nv=clamp(dot(N,V),0.,1.); vec3 R=reflect(-V,Ns); R=normalize(mix(R,Ns,.12)); float so=clamp(pow(nv+occ,1.5)-1.+occ,0.,1.); so*=mix(.55,1.,cav);
      float r1=clamp(rmap*(1.-.14*lipm),.22,.9), r2=r1*.60; 
      vec3 sp=amSpecDir(R,r1)*envF(nv,r1,.030)*1.05+amSpecDir(R,r2)*envF(nv,r2,.030)*.50; 
      sp*=(1.+.9*lipm)*mix(.45,1.,smoothstep(.02,.42,nv)); float fz=1.-nv; sp*=1.-.62*fz*(1.-smoothstep(-4.2,-1.8,vR.y)); sp+=amDiffuse(normalize(N+V*.5))*(fz*fz*fz*.045*(1.-lipm)*(.55+.9*nm.x)*smoothstep(3.,6.,vR.z+.4*(8.-abs(vR.x))));                          // the down on her cheeks catches light at the edge
      float nk=1.-smoothstep(-8.,-4.6,vR.y); irr=mix(irr,vec3(dot(irr,vec3(.3,.5,.2)))*vec3(1.05,1.,.96),nk*.7); float seam=mouth*(1.-smoothstep(.15,.62,occ)); sp*=1.-seam; irr*=1.-.72*seam*(1.-uDebug); irr+=vec3(.215,.190,.175)*(1.-smoothstep(-9.,-4.5,vR.y))*(1.-smoothstep(.2,.8,lum));
      if(uHairOn>.5){ vec3 hs=mix(vec3(1.),hairShade(vR),smoothstep(-9.,-5.,vR.y)); irr*=mix(vec3(mix(hs.x,hs.y,.62)),vec3(1.),vec3(.16,.09,.07)); so*=hs.y; }
      vec3 c=a*irr+sp*so;
      if(uDebug>.5) c=uDebug<1.5?vec3(occ):uDebug<2.5?irr*.5:uDebug<3.5?a:uDebug<4.5?sp*so*2.:vec3(.5+vT);
      if(uEngr>.5){ gl_FragColor=vec4(engrave(vR,dot(irr,vec3(.45))+dot(sp*so,vec3(1.2)),sqrt(a)*1.12,smoothstep(.10,.30,alb.r-alb.g)*.75),1.); return; }
      gl_FragColor=amFinish(c,1.); }` });
}
export function insideMaterial(shared) { // mouth lining, eye sockets, gums, tongue, teeth
  return new THREE.ShaderMaterial({ side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 200, uniforms: { ...lightUniforms, ...shared, uOpen: { value: 0 } },
    vertexShader: POSE + `attribute float vid,part; varying vec3 vN,vW,vR,vB; varying vec4 vL; varying float vPart; void main(){ ivec2 q=at(vid); vec3 b=texelFetch(tBase,q,0).xyz,p=b+texelFetch(tDelta,q,0).xyz; vL=texelFetch(tLight,q,0); vW=posed(p,1.); vN=rotv(texelFetch(tNormal,q,0).xyz,uRotV); vR=p; vB=b; vPart=part; gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.); }`,
    fragmentShader: LIGHT_GLSL + POSE + NOISE + SPEC + MOUTH + /* glsl */`uniform float uOpen,uTD; varying vec3 vN,vW,vR,vB; varying vec4 vL; varying float vPart;
    void main(){ vec3 N=normalize(vN),V=normalize(cameraPosition-vW); if(dot(N,V)<0.) N=-N; vec3 a=vec3(.30,.075,.065); float wet=.35,k=1.;
      float depth=clamp((vR.z-6.5)/4.6,0.,1.); float vis=mix(.015,.55,depth*depth)*mix(.35,1.,uOpen);
      if(vPart>3.5){ a=vec3(.76,.645,.535)*(.93+.14*vn(vB*vec3(1.4,.4,1.4)+3.)); wet=.30; vis=toothLight(vR)*(vPart>4.5?.42*mix(.10,1.,1.-smoothstep(.22,.62,abs(vR.x)/max(uMouW,.6))):1.)*mix(.80,1.,smoothstep(.30,.95,dot(N,rotv(normalize(vec3(vB.x*.30,.0,1.)),uRotV)))); a*=mix(vec3(.80,.81,.84),vec3(.89,.87,.83),smoothstep(-3.42,-3.05,vB.y-uTD)); k=.6; N=normalize(mix(N,rotv(normalize(vec3(vB.x*.30,.10,1.)),uRotV),.62)); }                      // ivory, never white
      else if(vPart>3.15){ float md=exp(-vB.x*vB.x*22.); a=vec3(.56,.215,.190)*(1.-.18*md)*(.88+.26*vn(vB*13.)); wet=.24; vis=(.10+.90*smoothstep(7.2,10.1,vB.z))*mix(.34,1.,mouthLight(vR))*.70*mix(1.,.45,smoothstep(.55,1.,abs(vR.x)/max(uMouW,.6))); k=3.4; N=normalize(N+vec3(vn(vB*17.)-.5,0.,vn(vB*17.+9.)-.5)*.22); }   // tongue
      else if(vPart>2.5){ float by=vB.y-uTD,gap=by>-2.97?1.-smoothstep(-2.15,-1.65,by):smoothstep(-4.45,-4.0,by); a=mix(vec3(.56,.245,.215)*(.88+.24*vn(vR*9.)),vec3(.70,.55,.45),gap); wet=.36; vis=mix(mouthLight(vR)*.9,toothLight(vR)*.80,gap); if(by<-2.97) vis*=.5*mix(.06,1.,1.-smoothstep(.18,.55,abs(vR.x)/max(uMouW,.6))); k=.5; }   // gum; between the teeth it is only shade
      else if(vPart>1.5){ a=vec3(.40,.17,.14); vis=.10; k=.1; }
      vec3 dim=mix(vec3(1.22,.86,.74),vec3(1.),smoothstep(.05,.75,vis)); vec3 c=a*amDiffuse(N)*vis*dim;            // what light there is in a mouth has been through skin
      if(vPart<1.5) c+=vec3(.170,.045,.038)*mix(.30,1.,depth)*uOpen; float nv=max(dot(N,V),0.); c+=amSpecDir(reflect(-V,N),wet)*envF(nv,wet,.04)*vis*.8*k; gl_FragColor=amFinish(c,1.); }` });
}
export function eyeMaterial(shared, side) {
  return new THREE.ShaderMaterial({ uniforms: { ...lightUniforms, ...shared, uC: { value: new THREE.Vector3() }, uR: { value: 1.548 }, uG: { value: new THREE.Matrix3() }, uPupil: { value: .36 }, uLidU: { value: new Float32Array(9) }, uLidL: { value: new Float32Array(9) }, uSide: { value: side } },
    vertexShader: POSE + `uniform vec3 uC; uniform float uR; uniform mat3 uG; varying vec3 vL,vE,vW; void main(){ vec3 d=normalize(position); float t=acos(clamp(d.z,-1.,1.)); vL=d*uR*(1.+.075*(1.-smoothstep(0.,.50,t))); vE=uG*vL; vW=posed(uC+vE,1.); gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.); }`,
    fragmentShader: LIGHT_GLSL + POSE + NOISE + /* glsl */`varying vec3 vL,vE,vW; uniform float uR,uPupil,uSide; uniform mat3 uG; uniform float uLidU[9],uLidL[9];
    float lid(float a[9], float x){ float f=clamp((x+1.)*4.,0.,7.999); int i=int(f); float t=f-float(i); t=t*t*(3.-2.*t); return mix(a[i],a[i+1],t); }
    float card(vec3 r, vec3 c, vec2 hs, float soft){ vec3 u=normalize(cross(vec3(0.,1.,0.),c)),v=cross(c,u); float d=dot(r,c); if(d<=.05) return 0.; vec2 q=vec2(dot(r,u),dot(r,v))/d; vec2 e=(1.-smoothstep(hs-soft,hs+soft,abs(q))); return e.x*e.y; }
    void main(){
      vec3 V=normalize(cameraPosition-vW); vec3 lv=rotv(V,-uRotV)*uG; vec3 d=normalize(vL); float th=acos(clamp(d.z,-1.,1.)); float IR=.374;
      float cz=1.-smoothstep(.36,.50,th); vec3 nl=normalize(mix(d,normalize(vec3(d.xy*1.95,d.z)),cz));                    // the cornea is a tighter sphere
      vec3 rl=refract(-lv,nl,1./1.336); float pz=uR*cos(IR)*.965; vec3 q=vL+rl*max((pz-vL.z)/min(rl.z,-.1),0.); vec2 ip=q.xy/(uR*sin(IR)); float r=length(ip),an=atan(ip.y,ip.x);
      vec3 N=rotv(uG*d,uRotV),Nc=rotv(uG*nl,uRotV);
      // --- white of the eye: never white
      float out1=length(d.xy); vec3 sc=vec3(.665,.605,.555); sc=mix(sc,vec3(.62,.40,.335),smoothstep(.58,.98,out1)*.60); sc=mix(sc,vec3(.64,.37,.31),smoothstep(.40,.92,-uSide*(uG*d).x)*.55);
      vec3 vp=d*vec3(7.,15.,7.)+uSide*3.7; vp+=1.3*vn(d*9.); float vein=pow(max(0.,1.-abs(vn(vp)*2.-1.)),11.)+.6*pow(max(0.,1.-abs(vn(vp*2.3+5.)*2.-1.)),12.); sc=mix(sc,vec3(.52,.16,.12),clamp(vein*.42*smoothstep(.42,.95,out1),0.,.6));
      sc*=.94+.12*vn(d*5.+2.);
      // --- iris: grey green, warm around the pupil, fibres at three sizes
      float pr=uPupil*(1.+.03*sin(an*3.+1.)); float k=clamp((r-pr)/(1.-pr),0.,1.); vec2 ca=vec2(cos(an),sin(an));
      float f1=vn(vec3(ca*5.,r*1.3+uSide)),f2=vn(vec3(ca*14.,r*1.7+4.+uSide)),f3=vn(vec3(ca*34.,r*2.2+9.)); float fib=.30*f1+.38*f2+.32*f3; float ridge=1.-abs(2.*vn(vec3(ca*22.,r*1.4+2.))-1.);
      vec3 ic=mix(vec3(.050,.066,.060),vec3(.205,.235,.190),smoothstep(.22,.80,fib)); ic=mix(ic,vec3(.30,.31,.25),pow(max(0.,ridge),5.)*.45*smoothstep(.05,.4,k));
      float col=.30+.10*(f1-.5)+.06*(f2-.5); ic=mix(ic,vec3(.17,.098,.045)*(.6+.8*f2),(1.-smoothstep(col-.12,col+.14,k))*.62); ic*=1.-.35*(1.-smoothstep(.0,.10,abs(k-col-.05)));
      float cry=smoothstep(.62,.80,vn(vec3(ca*7.,k*5.+3.))); ic*=1.-.45*cry*smoothstep(.2,.5,k)*(1.-smoothstep(.75,.95,k));
      ic=mix(ic,vec3(.018,.022,.024),smoothstep(.72,1.0,r+.05*(f2-.5))*.86);
      vec2 kd=normalize((rotv(uKeyDir,-uRotV)*uG).xy); ic*=.62+1.15*smoothstep(-.7,.95,dot(ip,-kd)*(1.-.3*r));                 // the cornea throws the key to the far side
      vec3 base=mix(ic,vec3(.0035),1.-smoothstep(pr-.045,pr+.045,r)); float lim=smoothstep(.90,1.10,r); 
      // --- lids: shade and wetness from where the margins really are
      vec3 e=vE/uR; float x=clamp(e.x/.80,-1.,1.),u=lid(uLidU,x),l=lid(uLidL,x); float du=u-e.y,dl=e.y-l; 
      float occ=mix(.20,1.,smoothstep(-.03,.36,du))*mix(.45,1.,smoothstep(-.02,.17,dl)); occ*=mix(.46,1.,(1.-smoothstep(.55,1.0,abs(e.x+.02*uSide)))); 
      vec3 irr=amDiffuse(normalize(mix(N,rotv(vec3(0.,0.,1.),uRotV),.25)))*mix(vec3(occ*1.06,occ*.97,occ*.94),vec3(occ),.3)*.86;
      vec3 c=mix(base*1.55,sc,lim)*irr;
      // --- wet reflections
      vec3 R=reflect(-V,Nc); float nv=max(dot(Nc,V),0.),F=.021+.979*pow(max(0.,1.-nv),5.); float open=smoothstep(-.01,.055,du)*smoothstep(-.01,.03,dl); float lash=smoothstep(.0,.20,du);
      vec3 key=vec3(1.,.985,.96)*card(R,uKeyDir,vec2(.30,.40),.05)*44.*mix(.45,1.,lash); key*=.82+.18*step(.012,abs(dot(R,normalize(cross(vec3(0.,1.,0.),uKeyDir)))));
      vec3 env=key+vec3(.8,.88,1.)*card(R,normalize(vec3(.78,.05,.6)),vec2(.22,.65),.18)*3.4+amSpecDir(R,.35)*.55*lash;
      c+=env*F*open; c+=amSpecDir(reflect(-V,N),.30)*.02*lim*open;
      c+=vec3(.9,.88,.86)*(1.-smoothstep(.0,.030,abs(dl-.018)))*.026*amDiffuse(vec3(0.,.5,.8));                                         // tear line
      gl_FragColor=amFinish(c,1.); }` });
}
export function hairlineMaterial(shared) { // brows and lashes: ribbons that never get thinner than a pixel, they fade instead
  return new THREE.ShaderMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false, uniforms: { ...lightUniforms, ...shared, uPx: { value: .03 }, uHair: { value: new THREE.Vector3(.055, .032, .020) } },
    vertexShader: POSE + /* glsl */`attribute vec4 s; attribute vec2 m; uniform float uPx; varying float vA,vT,vK,vS; varying vec3 vTan,vW; varying vec3 vL;
    vec3 P(float i){ ivec2 q=at(i); return posed(texelFetch(tBase,q,0).xyz+texelFetch(tDelta,q,0).xyz,1.); }
    void main(){ float t=s.z; vec3 p=P(s.x),q=P(s.y); vec3 d=normalize(q-p)*(t>.99?-1.:1.); vec3 v=normalize(cameraPosition-p); vec3 sd=normalize(cross(d,v)); 
      float kind=m.x, w=(kind<.5?.0090:kind<1.5?.0125:.0085)*(.75+.5*m.y)*(kind<.5?mix(.8,.25,t*t):mix(1.,.10,t)); float ww=max(w,uPx*.62); vA=clamp(w/ww,0.,1.)*(kind<.5?smoothstep(0.,.12,t+.04)*(1.-.5*t):1.); p+=sd*ww*s.w; p+=v*.02;
      vTan=d; vT=t; vK=kind; vS=s.w; vW=p; vL=texelFetch(tLight,at(s.x),0).rgb; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
    fragmentShader: LIGHT_GLSL + /* glsl */`varying float vA,vT,vK,vS; varying vec3 vTan,vW; varying vec3 vL; uniform vec3 uHair;
    void main(){ vec3 V=normalize(cameraPosition-vW),H=normalize(V+uKeyDir); float th=dot(normalize(vTan),H); vec3 c=(vK<.5?uHair:uHair*.35)*(.55+.45*vT)*amDiffuse(normalize(V+vec3(0.,.4,0.))); c+=uKeyCol*pow(max(0.,1.-th*th),24.)*.012; float a=vA*(1.-smoothstep(.35,1.,abs(vS))*.75)*(vK<.5?.72:.95); gl_FragColor=amFinish(c,a); }` });
}
export function tearMaterial(shared) {
  return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { ...lightUniforms, ...shared },
    vertexShader: POSE + `attribute float vid; varying vec3 vN,vW; void main(){ ivec2 q=at(vid); vec3 b=texelFetch(tBase,q,0).xyz,p=b+texelFetch(tDelta,q,0).xyz; vW=posed(p,1.); vN=rotv(texelFetch(tNormal,q,0).xyz,uRotV); gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.); }`,
    fragmentShader: LIGHT_GLSL + `varying vec3 vN,vW; void main(){ vec3 N=normalize(vN),V=normalize(cameraPosition-vW); if(dot(N,V)<0.) N=-N; vec3 R=reflect(-V,N); vec3 c=amSpecDir(R,.16)*.045; gl_FragColor=vec4(amTone(c),.5); }` });
}
export function backdropMaterial(uniforms) {
  return new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { ...lightUniforms, ...uniforms }, vertexShader: 'varying vec2 v; void main(){ v=position.xy; gl_Position=vec4(position.xy,1.,1.); }',
    fragmentShader: LIGHT_GLSL + /* glsl */`varying vec2 v; uniform float uAspect,uTime; float disc(vec2 p, vec2 c, float r, float s){ return smoothstep(r+s,r-s,length(p-c)); }
    uniform float uEngr; void main(){ if(uEngr>.5){ gl_FragColor=vec4(.93,.915,.885,1.); return; } vec2 p=vec2(v.x*uAspect,v.y); vec3 c=mix(vec3(.70,.84,.90),vec3(.62,.78,.88),smoothstep(-1.,1.,v.y+.15*sin(p.x*1.1+.6)));   // a pale sky, far out of focus
      c+=vec3(.16,.13,.10)*exp(-dot(p-vec2(-.85,-.35),(p-vec2(-.85,-.35))*vec2(.9,1.6))*1.3)+vec3(.10,.08,.07)*exp(-dot(p-vec2(.9,.55),(p-vec2(.9,.55))*vec2(1.2,1.8))*1.6);
      gl_FragColor=amFinish(c*.98,1.); }` });
}
export function clothMaterial(shared) {
  return new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { ...lightUniforms, ...shared, uCloth: { value: new THREE.Vector3(.235, .30, .36) } },
    vertexShader: `varying vec3 vN,vW; varying vec2 vUv; varying float vO; attribute float occ; void main(){ vUv=uv; vW=position; vN=normal; vO=occ; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`,
    fragmentShader: LIGHT_GLSL + NOISE + ENGRAVE + /* glsl */`varying vec3 vN,vW; varying vec2 vUv; varying float vO; uniform vec3 uCloth;
    void main(){ vec3 N=normalize(vN),V=normalize(cameraPosition-vW); if(dot(N,V)<0.) N=-N; float rib=sin(vUv.x*6.28318*150.); float fw=fwidth(vUv.x*150.); rib*=1.-smoothstep(.2,.6,fw); float col=1.-smoothstep(.90,1.0,vUv.y); float k=.95+.09*rib*col+.05*(vn(vW*2.)-.5)+.10*(vn(vW*vec3(9.,16.,9.))-.5);
      float fz=pow(max(0.,1.-max(dot(N,V),0.)),3.); vec3 c=uCloth*amDiffuse(N)*vO*k+uCloth*fz*.18*amDiffuse(V)*vO; gl_FragColor=uEngr>.5?vec4(engrave(vW,dot(amDiffuse(N),vec3(.33))*vO,vec3(.93),0.),1.):amFinish(c,1.); }` });
}
