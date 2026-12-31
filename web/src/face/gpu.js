// The moving part, all on the graphics card: curves are summed on the cage, subdivided, given normals and lit, in four small off-screen passes.
import * as THREE from 'three';
import { LIGHT_GLSL, lightUniforms } from './light.js';
const FSV = 'void main(){ gl_Position=vec4(position.xy,0.,1.); }';
const PREC = 'precision highp sampler2DArray; precision highp usampler2DArray; precision highp usampler2D;\n';

export function createDeformer(renderer, F, T, base, restN, Tcoef, eyes) {
  const cw = 160, ch = Math.ceil(F.N / cw), nm = F.morphs.length, half = THREE.DataUtils.toHalfFloat, W = T.W, H = T.H;
  const tex = (o, f = THREE.NearestFilter) => { o.minFilter = o.magFilter = f; o.generateMipmaps = false; o.needsUpdate = true; return o; };
  const morphData = new Uint16Array(cw * ch * nm * 4); F.morphs.forEach((m, k) => { const o = cw * ch * 4 * k; for (let i = 0; i < m.d.length; i++) if (m.d[i]) morphData[o + i] = half(m.d[i]); });
  const uM = new THREE.DataArrayTexture(morphData, cw, ch, nm); uM.format = THREE.RGBAFormat; uM.type = THREE.HalfFloatType; tex(uM);
  const uS = new THREE.DataArrayTexture(T.sten, W, H, 4); uS.format = THREE.RGBAIntegerFormat; uS.type = THREE.UnsignedIntType; uS.internalFormat = 'RGBA32UI'; tex(uS);
  const uN4 = new THREE.DataTexture(T.nb, W, H, THREE.RGBAIntegerFormat, THREE.UnsignedIntType); uN4.internalFormat = 'RGBA32UI'; tex(uN4);
  const pad = (a, c, w) => { const o = new Float32Array(W * H * 4); for (let i = 0; i < T.total; i++) { for (let j = 0; j < c; j++) o[i * 4 + j] = a[i * c + j]; if (w) o[i * 4 + 3] = w(i); } return o; };
  const uB = tex(new THREE.DataTexture(pad(base, 3, (i) => { if (i >= T.p0) return 0; const z = base[i * 3 + 2]; for (let e = 0; e < 2; e++) { const c = eyes[e]; const d = Math.hypot(base[i * 3] - c[0], base[i * 3 + 1] - c[1], z - c[2]); if (d < 2.6 && z > c[2] - .3) return e + 1; } return 0; }), W, H, THREE.RGBAFormat, THREE.FloatType));
  const uRN = tex(new THREE.DataTexture(pad(restN, 3), W, H, THREE.RGBAFormat, THREE.FloatType));
  const tc = new Uint16Array(W * H * 12 * 4); for (let i = 0; i < T.total; i++) for (let k = 0; k < 48; k++) tc[((k >> 2) * W * H + i) * 4 + (k & 3)] = half(Tcoef[i * 48 + k]);
  const uT = new THREE.DataArrayTexture(tc, W, H, 12); uT.format = THREE.RGBAFormat; uT.type = THREE.HalfFloatType; tex(uT);
  const rt = (w, h) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, stencilBuffer: false, generateMipmaps: false });
  const rA = rt(cw, ch), rD = rt(W, H), rN = rt(W, H), rL = rt(W, H);
  const U = { uM: { value: uM }, uS: { value: uS }, uA: { value: rA.texture }, uB: { value: uB }, uRN: { value: uRN }, uNb: { value: uN4 }, uT: { value: uT }, uD: { value: rD.texture }, uNn: { value: rN.texture }, uL: { value: Array.from({ length: 16 }, () => new THREE.Vector3()) }, uHeadM: { value: new THREE.Matrix3() },
    uEyeC: { value: eyes.map((c) => new THREE.Vector3(...c)) }, uEyeR: { value: F.h.eyeR }, uEyeD: { value: [new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, 1)] } };
  const M = (v, f, o = {}) => new THREE.ShaderMaterial({ vertexShader: v, fragmentShader: PREC + f, uniforms: { ...lightUniforms, ...U }, depthTest: false, depthWrite: false, blending: THREE.NoBlending, ...o });
  const quad = new THREE.PlaneGeometry(2, 2), ig = new THREE.InstancedBufferGeometry(); ig.index = quad.index; ig.setAttribute('position', quad.attributes.position); const lw = new THREE.InstancedBufferAttribute(new Float32Array(nm * 2), 2); lw.setUsage(THREE.DynamicDrawUsage); ig.setAttribute('lw', lw);
  const cam = new THREE.Camera(), one = (g, m) => { const s = new THREE.Scene(), x = new THREE.Mesh(g, m); x.frustumCulled = false; s.add(x); return s; };
  const sA = one(ig, M('attribute vec2 lw; flat varying vec2 v; void main(){ v=lw; gl_Position=vec4(position.xy,0.,1.); }', 'uniform sampler2DArray uM; flat varying vec2 v; void main(){ gl_FragColor=texelFetch(uM,ivec3(gl_FragCoord.xy,int(v.x+.5)),0)*v.y; }', { transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor }));
  const sD = one(quad, M(FSV, `uniform usampler2DArray uS; uniform sampler2D uA,uB; uniform vec3 uEyeC[2],uEyeD[2]; uniform float uEyeR;
    void main(){ ivec2 p=ivec2(gl_FragCoord.xy); vec4 s=vec4(0.); for(int l=0;l<4;l++){ uvec4 a=texelFetch(uS,ivec3(p,l),0); if(l>0&&a.x>>15==10923u) break; for(int k=0;k<4;k++){ uint q=a[k]; float w=float(q>>15)/65535.*1.5-.25; int i=int(q&32767u); s+=w*texelFetch(uA,ivec2(i%${cw},i/${cw}),0); } }
      vec4 b=texelFetch(uB,p,0); if(b.w>.5){ int e=int(b.w-.5); vec3 q=b.xyz+s.xyz-uEyeC[e]; float r=max(length(q),1e-4); vec3 d=q/r; float t=acos(clamp(dot(d,uEyeD[e]),-1.,1.)); float R=uEyeR*(1.+.075*(1.-smoothstep(0.,.50,t)))+.018; if(r<R&&d.z>-.1) s.xyz+=d*(R-r); }
      gl_FragColor=s; }`));
  const sN = one(quad, M(FSV, `uniform usampler2D uNb; uniform sampler2D uB,uD,uRN; vec3 A(uint i){ ivec2 q=ivec2(int(i)%${W},int(i)/${W}); return texelFetch(uB,q,0).xyz; } vec3 Dl(uint i){ ivec2 q=ivec2(int(i)%${W},int(i)/${W}); return texelFetch(uD,q,0).xyz; }
    void main(){ ivec2 p=ivec2(gl_FragCoord.xy); uvec4 n=texelFetch(uNb,p,0); vec3 a=A(n.x)-A(n.z),b=A(n.y)-A(n.w),da=Dl(n.x)-Dl(n.z),db=Dl(n.y)-Dl(n.w); vec3 c0=cross(a,b),c1=cross(a+da,b+db); float l0=length(c0),l1=length(c1); vec3 r=texelFetch(uRN,p,0).xyz;
      if(l0<1e-7||l1<1e-7){ gl_FragColor=vec4(r,0.); return; } vec3 u=c0/l0,v=c1/l1; float s=sign(dot(u,r)+1e-6); vec3 m=r+s*(v-u); float l=length(m); gl_FragColor=vec4(l>1e-4?m/l:r,clamp(log2(max(l1/l0,1e-3)),-3.,3.)); }`));
  const sL = one(quad, M(FSV, LIGHT_GLSL + `uniform sampler2DArray uT; uniform sampler2D uNn,uRN,uD; uniform vec3 uL[16]; uniform mat3 uHeadM;
    void main(){ ivec2 p=ivec2(gl_FragCoord.xy); vec3 e=vec3(0.); for(int k=0;k<4;k++){ vec4 r=texelFetch(uT,ivec3(p,k),0),g=texelFetch(uT,ivec3(p,k+4),0),b=texelFetch(uT,ivec3(p,k+8),0); for(int j=0;j<4;j++) e+=vec3(r[j],g[j],b[j])*uL[k*4+j]; }
      vec3 n=texelFetch(uNn,p,0).xyz,n0=texelFetch(uRN,p,0).xyz; vec3 q=amDiffuse(uHeadM*n)/max(amDiffuse(uHeadM*n0),vec3(.02)); float o=texelFetch(uD,p,0).w;
      e=max(e,vec3(.004))*clamp(q,.2,4.)*exp(clamp(o,-3.,3.)*vec3(.88,1.,1.03)); vec3 full=amDiffuse(uHeadM*n); gl_FragColor=vec4(min(e,full*1.25),clamp(dot(e,vec3(.33))/max(dot(full,vec3(.33)),.02),0.,1.2)); }`));
  const byName = new Map(F.morphs.map((m, i) => [m.name, i])), q = new THREE.Quaternion();
  return { uniforms: U, dispose() { for (const t of [uM, uS, uN4, uB, uRN, uT, rA, rD, rN, rL, quad, ig]) t.dispose(); }, tex: { base: uB, delta: rD.texture, normal: rN.texture, light: rL.texture, restN: uRN },
    run(weights, headM, sh) {
      let n = 0; for (const [k, w] of weights) { const i = byName.get(k); if (i === undefined || Math.abs(w) < 1e-4) continue; lw.array[n * 2] = i; lw.array[n * 2 + 1] = w; n++; } lw.needsUpdate = true; ig.instanceCount = n;
      U.uHeadM.value.copy(headM); for (let i = 0; i < 16; i++) U.uL.value[i].set(sh[i * 3], sh[i * 3 + 1], sh[i * 3 + 2]);
      const r = renderer, old = r.getRenderTarget(), ac = r.autoClear; r.autoClear = false; r.setRenderTarget(rA); r.setClearColor(0, 0); r.clear(true, false, false); if (n) r.render(sA, cam); r.setRenderTarget(rD); r.render(sD, cam); r.setRenderTarget(rN); r.render(sN, cam); r.setRenderTarget(rL); r.render(sL, cam); r.setRenderTarget(old); r.autoClear = ac; } };
}
