// The lens and the film: 4x multisampled picture, a soft edge of focus, faint bloom, vignette and grain. One extra pass.
import * as THREE from 'three';
export function createLens(r) {
  let rt = null; const u = { t: { value: null }, uPx: { value: new THREE.Vector2() }, uAspect: { value: 1 }, uT: { value: 0 }, uFocus: { value: new THREE.Vector4(0, .1, .5, .7) }, uAmt: { value: 1 } };
  const m = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: u, vertexShader: 'varying vec2 v; void main(){ v=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: /* glsl */`varying vec2 v; uniform sampler2D t; uniform vec2 uPx; uniform float uAspect,uT,uAmt; uniform vec4 uFocus;
    float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
    void main(){ vec2 q=(v*2.-1.-uFocus.xy)/uFocus.zw; q.y*=q.y<0.?1.4:1.; float coc=smoothstep(.95,1.7,length(q))*uAmt; vec3 c=texture2D(t,v).rgb; vec3 s=c; float wsum=1.; vec2 R=vec2(1.,uAspect)*(.0010+.0085*coc);
      float Rp=R.x/uPx.x, lod=log2(max(1.,Rp*.62)); for(int i=0;i<10;i++){ float a=float(i)*2.39996,k=sqrt((float(i)+.7)/10.); s+=textureLod(t,v+vec2(cos(a),sin(a))*k*R,lod).rgb; wsum+=1.; }                 // a fixed disc of taps from the smaller copies: smooth, no speckle
      s/=wsum; c=mix(c,s,mix(.22,1.,smoothstep(0.,.25,coc)));
      vec3 b=(texture2D(t,v,4.5).rgb+texture2D(t,v+uPx*22.,5.).rgb+texture2D(t,v-uPx*22.,5.).rgb)/3.; c+=max(b-.62,0.)*.10*(1.-c);                       // light spilling in the glass
      float l=dot(c,vec3(.3,.59,.11)); c=mix(vec3(l),c,.97); c=mix(c,c*vec3(1.030,1.,.968)+vec3(-.002,.001,.005),1.); 
      vec2 g=v*2.-1.; c*=1.-.13*smoothstep(.55,1.6,length(g*vec2(min(uAspect,1.),1.)));
      float n=h(gl_FragCoord.xy+fract(uT)*vec2(311.,173.))-.5; c+=n*.020*(1.-abs(l*2.-1.)*.5); gl_FragColor=vec4(c,1.); }` });
  const sc = new THREE.Scene(), cam = new THREE.Camera(), q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m); q.frustumCulled = false; sc.add(q);
  return { uniforms: u, resize(w, h) { rt?.dispose(); rt = new THREE.WebGLRenderTarget(w, h, { samples: 4, type: THREE.UnsignedByteType, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, depthBuffer: true, stencilBuffer: false }); u.t.value = rt.texture; u.uPx.value.set(1 / w, 1 / h); u.uAspect.value = w / h; },
    draw(scene, c, now) { const f = new THREE.Vector3(0, 1.5, 8).project(c), e = new THREE.Vector3(9.2, 17.5, 8).project(c); u.uFocus.value.set(f.x, f.y, Math.abs(e.x - f.x), Math.abs(e.y - f.y)); u.uT.value = now * 7.13 % 1; r.setRenderTarget(rt); r.setClearColor(0xc0c8d0, 1); r.clear(true, true, false); r.render(scene, c); r.setRenderTarget(null); r.render(sc, cam); },
    dispose() { rt?.dispose(); m.dispose(); } };
}
