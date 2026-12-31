import * as THREE from 'three';
import { createHair, SKIN_OCCLUSION_GLSL } from '../../src/hair/index.js';
import { LIGHT_GLSL } from '../../src/face/light.js';
let S;
window.init = async () => {
  const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); r.toneMapping = THREE.NoToneMapping; document.body.appendChild(r.domElement);
  const j = await (await fetch('/head.json')).json(), b = await (await fetch('/head.bin')).arrayBuffer();
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(b, 0, j.n * 3), 3)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(b, j.n * 12, j.t * 3), 1)); g.computeVertexNormals();
  const hair = await createHair({ assetBase: '/assets/', coverage: window.COV || 'msaa' }), scene = new THREE.Scene(), head = new THREE.Group();
  const m = new THREE.ShaderMaterial({ uniforms: { ...hair.uniforms, uHairOcc: { value: hair.skinOcclusion.texture }, uHairCentre: { value: hair.skinOcclusion.centre }, uOccOn: { value: 1 } },
    vertexShader: 'varying vec3 vR,vN,vW; void main(){ vR=position; vN=normalize(mat3(modelMatrix)*normal); vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
    fragmentShader: `varying vec3 vR,vN,vW; uniform float uOccOn; ${LIGHT_GLSL} ${SKIN_OCCLUSION_GLSL}
      void main(){ vec3 N=normalize(vN),V=normalize(cameraPosition-vW); vec3 o=mix(vec3(1.),hairOcclusion(vR),uOccOn); vec3 key=uKeyCol*clamp((dot(N,uKeyDir)+.2)/1.2,0.,1.), all=amDiffuse(N);
        vec3 alb=vec3(.60,.38,.29)*1.05; alb=mix(alb,vec3(.03,.018,.012),o.z*uOccOn*0.); float lips=0.;
        for(int s=-1;s<2;s+=2){ vec2 q=(vR.xy-vec2(float(s)*3.1,3.5))/vec2(1.5,.5); if(vR.z>6.) alb=mix(alb,vec3(.03,.02,.015),smoothstep(1.2,.8,length(q))*.9); vec2 b=(vR.xy-vec2(float(s)*3.6,6.2-.12*pow(abs(vR.x)-3.8,2.)))/vec2(2.3,.33); if(vR.z>6.) alb=mix(alb,vec3(.07,.045,.03),smoothstep(1.2,.4,length(b))*.75); }
        vec2 q=(vR.xy-vec2(0.,-3.3))/vec2(2.2,.85); if(vR.z>8.) alb=mix(alb,vec3(.42,.17,.15),smoothstep(1.1,.7,length(q))*.8);
        vec3 c=alb*(max(all-key,all*.2)*o.x+key*o.y)+.028*amSpecDir(reflect(-V,N),.5)*o.y; gl_FragColor=amFinish(c,1.); }` });
  head.add(new THREE.Mesh(g, m), hair.object3D); scene.add(head);
  const bg = document.createElement('canvas'); bg.width = 64; bg.height = 128; const x = bg.getContext('2d'), gr = x.createLinearGradient(0, 0, 20, 128); gr.addColorStop(0, '#e9eef3'); gr.addColorStop(.6, '#dde3e8'); gr.addColorStop(1, '#c9cdd0'); x.fillStyle = gr; x.fillRect(0, 0, 64, 128); const bt = new THREE.CanvasTexture(bg); bt.colorSpace = THREE.SRGBColorSpace; scene.background = bt;
  S = { r, scene, head, hair, cam: new THREE.PerspectiveCamera(20, 1, 10, 300), m, bt }; return hair.stats;
};
window.shot = (o = {}) => { const { r, scene, head, hair, cam, m, bt } = S, w = o.w || 390, h = o.h || 700, D = Math.PI / 180; r.setPixelRatio(o.dpr || 2); r.setSize(w, h); cam.aspect = w / h; const dist = 92, ch = o.ch || 24 / w * h; cam.fov = 2 * Math.atan(ch / 2 / dist) / D; cam.position.set(o.cx || 0, o.cy ?? 2.5, 6 + dist); cam.lookAt(o.cx || 0, o.cy ?? 2.5, 6); if (o.ref) { const H = o.ch || 17.7, cy = o.cy ?? -1.66; cam.position.set(0, 3.5, 8 + 127); cam.lookAt(0, 3.5, 8); cam.fov = 2 * Math.atan(H / 2 / 127) / D; cam.setViewOffset(w, h, 0, (3.5 - cy) / H * h, w, h); } else cam.clearViewOffset(); cam.updateProjectionMatrix(); // ref: eye level, 127 cm away, the crop of Rob's picture
  const piv = new THREE.Vector3(0, -3.5, .5), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-(o.pitch || 0) * D, (o.yaw || 0) * D, -(o.roll || 0) * D, 'YXZ')); head.quaternion.copy(q); head.position.copy(piv).sub(piv.clone().applyQuaternion(q));
  hair.update(0, new THREE.Quaternion()); if (o.motion) { for (let i = 1; i <= o.motion; i++) hair.update(i / 60, new THREE.Quaternion().slerp(q, Math.min(1, i / 12))); } else hair.update(5, q);
  for (const k in hair.parts) hair.parts[k].visible = !o.only || o.only.includes(k); hair.uniforms.uCount.value = o.count ? 1 : 0; m.uniforms.uOccOn.value = o.occ === false ? 0 : 1; if (o.set) for (const k in o.set) { const v = hair.uniforms[k].value; if (v.set) v.set(...o.set[k]); else hair.uniforms[k].value = o.set[k]; }
  if (o.count) { scene.background = new THREE.Color(0); m.colorWrite = false; for (const k in hair.parts) Object.assign(hair.parts[k].material, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, alphaToCoverage: false, needsUpdate: true }); }
  r.render(scene, cam); return r.domElement.toDataURL('image/png').slice(22); };
