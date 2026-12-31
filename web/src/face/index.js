// createFace(): the head, its light and its lens. See DESIGN.md for the contract and assets/face/README.md for the hair mount.
import * as THREE from 'three';
import { loadFace } from './decode.js';
import { buildTopology, pointNormals } from './topology.js';
import { createDeformer } from './gpu.js';
import { studioSH, lightUniforms } from './light.js';
import * as MAT from './materials.js';
import { createLens } from './lens.js';
import { garment } from './garment.js';
import { mapCurves } from './curvemap.js';
import { createProbe } from './probe.js';
import { createPacer } from './pace.js';

const RAD = Math.PI / 180, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), ss = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };

export async function createFace(canvas, { assetBase = 'assets', look = 'real', maxPixelRatio = 2, onProgress, fixedScale = 0, preserve = false, quality = 'auto', textures = 'auto' } = {}) {
  const base = assetBase.replace(/\/$/, '') + '/face/'; let bytes = 0; const add = (n) => { bytes += n; onProgress?.(Math.min(.95, bytes / 1.9e6)); };
  // half-size skin maps (a quarter of the memory) on request, or where the browser says memory is short
  const small = textures === 'half' || (textures === 'auto' && (globalThis.navigator?.deviceMemory || 8) <= 3);
  const image = async (n) => { const r = await fetch(base + n); if (!r.ok) throw new Error(`face: ${n} ${r.status}`); const b = await r.blob(); add(b.size); const o = { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }; return createImageBitmap(b, small && n !== 'skin2.webp' ? { ...o, resizeWidth: 1024, resizeHeight: 1024, resizeQuality: 'high' } : o); };
  const [F, bCol, bNrm, bHead] = await Promise.all([loadFace(base + 'face.bin.gz', add), image('skin.webp'), image('relief.webp'), image('skin2.webp')]);
  const T = buildTopology(F), h = F.h, eyesC = h.eyes.map((e) => e.c);
  const P0 = T.apply(F.pos, 3), restN = pointNormals(P0, T, F);
  for (let i = 0; i < T.nP; i++) { const o = (T.p0 + i) * 3, l = F.strands.lift[i] / 1000; for (let c = 0; c < 3; c++) P0[o + c] += restN[o + c] * l; }
  const Tc = T.apply(F.T, 48);
  const probe = createProbe(F);

  let gl, S; const headBone = new THREE.Group(), pivot = new THREE.Vector3(...h.pivot), head = new THREE.Object3D(); head.name = 'amanda-head'; headBone.position.copy(pivot); const inner = new THREE.Group(); inner.position.copy(pivot).negate(); headBone.add(inner); inner.name = 'amanda-rest-space';
  const stats = { fps: 0, scale: 1, triangles: 0, bytes, drawCalls: 0 };
  const cam = new THREE.PerspectiveCamera(12, 1, 60, 320); let hair = null, scale = 1, disposed = false, lost = false, hairCol = [.055, .032, .020];

  const build = () => {
    const r = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: preserve }); r.outputColorSpace = THREE.LinearSRGBColorSpace; r.toneMapping = THREE.NoToneMapping; r.autoClear = false; r.info.autoReset = false; r.sortObjects = true; gl = r;
    const def = createDeformer(r, F, T, P0, restN, Tc, eyesC);
    const mk = (img, mip = true) => { const t = new THREE.Texture(img); t.colorSpace = THREE.NoColorSpace; t.flipY = false; t.generateMipmaps = mip; t.minFilter = mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; t.anisotropy = Math.min(4, r.capabilities.getMaxAnisotropy()); t.needsUpdate = true; return t; };
    const tex = { col: mk(bCol), nrm: mk(bNrm), col2: mk(bHead), pore: null };
    const shared = { tBase: { value: def.tex.base }, tDelta: { value: def.tex.delta }, tNormal: { value: def.tex.normal }, tLight: { value: def.tex.light }, uPivot: { value: pivot }, uRotV: { value: new THREE.Vector3() }, uEngr: { value: look === 'engraved' ? 1 : 0 }, uMouU: { value: new Float32Array(9) }, uMouL: { value: new Float32Array(9) }, uMouW: { value: 2.4 }, uTD: { value: h.teethDY || 0 } };
    const scene = new THREE.Scene(), mesh = (g, m, o) => { const x = new THREE.Mesh(g, m); x.frustumCulled = false; x.renderOrder = o; x.matrixAutoUpdate = false; scene.add(x); return x; };
    const geo = (vid, idx, more = {}) => { const g = new THREE.BufferGeometry(); g.setAttribute('vid', new THREE.BufferAttribute(vid, 1)); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vid.length * 3), 3)); for (const k in more) g.setAttribute(k, more[k]); g.setIndex(new THREE.BufferAttribute(idx, 1)); return g; };
    const partOf = new Float32Array(T.vid.length), scalp = new Float32Array(T.vid.length); { const c = new Float32Array(F.N).fill(-6); for (let i = 0; i < F.scalp.length; i++) c[i] = (F.scalp[i] - 128) / 20; const f = T.apply(c, 1); for (let i = 0; i < scalp.length; i++) scalp[i] = f[T.vid[i]]; }   // cm inside the hairline
    
    const src = new Float32Array(F.N); for (let i = 0; i < F.N; i++) src[i] = i < h.parts.face ? 0 : i < h.parts.mouth ? 1 : i < h.parts.sockets ? 2 : i < h.ranges.gums[1] ? 3 : 4; { const m = F.morphs.find((x) => x.name === 'tongueOut'); if (m) for (let i = h.ranges.gums[0]; i < h.ranges.gums[1]; i++) if (m.d[i * 4 + 2]) src[i] = 3.3; const j = F.morphs.find((x) => x.name === 'jawOpen'); for (let i = h.ranges.gums[1]; i < F.N; i++) if (j.d[i * 4 + 1] < -.05) src[i] = 5; } const pp = new Float32Array(T.total); for (let i = 0; i < T.total; i++) { let m = 0; for (let k = 0; k < 16; k++) if (T.wt[i * 16 + k] > .001) m = Math.max(m, src[T.id[i * 16 + k]]); pp[i] = m; }
    for (let i = 0; i < T.vid.length; i++) partOf[i] = pp[T.vid[i]];
    const uvA = new THREE.BufferAttribute(T.uv, 2), partA = new THREE.BufferAttribute(partOf, 1);
    const mat = { skin: MAT.skinMaterial(shared, tex), inside: MAT.insideMaterial(shared), eyeL: MAT.eyeMaterial(shared, 1), eyeR: MAT.eyeMaterial(shared, -1), strand: MAT.hairlineMaterial(shared), tear: MAT.tearMaterial(shared), back: MAT.backdropMaterial({ uAspect: { value: 1 }, uTime: { value: 0 }, uEngr: shared.uEngr }), cloth: MAT.clothMaterial(shared) };
    mat.strand.uniforms.uHair.value.set(...hairCol).multiplyScalar(.9);
    mesh(new THREE.PlaneGeometry(2, 2), mat.back, -10);
    const idx = (a) => new THREE.BufferAttribute(a, 1), skinM = mesh(geo(T.vid, T.tri, { uv: uvA, part: partA, scalp: new THREE.BufferAttribute(scalp, 1) }), mat.skin, 0);
    const inVid = new Float32Array(T.total), inPart = new Float32Array(T.total); for (let i = 0; i < T.total; i++) { inVid[i] = i; inPart[i] = pp[i]; }
    const inside = (t) => { const o = new Uint32Array(t.length + T.triMouth.length); for (let i = 0; i < t.length; i++) o[i] = T.vid[t[i]]; o.set(T.triMouth, t.length); return idx(o); }, inIdx = inside(T.triIn).array;
    const inG = geo(inVid, inIdx, { part: new THREE.BufferAttribute(inPart, 1) }); mesh(inG, mat.inside, .5);
    const lods = [[skinM.geometry.index, inG.index], [idx(T.triLo), inside(T.triInLo)]];
    const ball = new THREE.SphereGeometry(1, 36, 26, 0, Math.PI * 2, 0, 2.3); ball.rotateX(Math.PI / 2); const eyeM = [mesh(ball, mat.eyeL, 1), mesh(ball, mat.eyeR, 1)];
    [mat.eyeL, mat.eyeR].forEach((m, i) => { m.uniforms.uC.value.set(...eyesC[i]); m.uniforms.uR.value = h.eyeR; });
    mesh(geo(inVid, T.triLac), mat.tear, 2);
    { const n = F.strands.n, p = F.strands.pts, s = new Float32Array(n * p * 2 * 4), m = new Float32Array(n * p * 2 * 2), ix = new Uint32Array(n * (p - 1) * 6); let k = 0; for (let i = 0; i < n; i++) for (let j = 0; j < p; j++) { const v = T.p0 + i * p + j, nx = j < p - 1 ? v + 1 : v - 1; for (let e = 0; e < 2; e++) { const o = (i * p + j) * 2 + e; s.set([v, nx, j / (p - 1), e ? 1 : -1], o * 4); m.set([F.strands.meta[i * 3], F.strands.meta[i * 3 + 1] / 255], o * 2); } if (j < p - 1) { const a = (i * p + j) * 2; ix.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], k); k += 6; } }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * p * 6), 3)); g.setAttribute('s', new THREE.BufferAttribute(s, 4)); g.setAttribute('m', new THREE.BufferAttribute(m, 2)); g.setIndex(new THREE.BufferAttribute(ix, 1)); mesh(g, mat.strand, 5); }
    mesh(garment(), mat.cloth, 0);
    scene.add(headBone); const lens = createLens(r); 
    S = { r, def, shared, scene, mat, lens, eyeM, skinM, inG, lods, lod: -1, tex };
  };
  const resize = () => { if (!S) return; const w = Math.max(1, canvas.clientWidth || canvas.width), hh = Math.max(1, canvas.clientHeight || canvas.height), pr = Math.min(globalThis.devicePixelRatio || 1, maxPixelRatio) * scale; S.r.setPixelRatio(1); const W = Math.max(2, Math.round(w * pr)), H = Math.max(2, Math.round(hh * pr)); S.r.setSize(W, H, false); S.lens.resize(W, H); frame(W / H, H); };
  // facets only show when a centimetre of her is more than about 60 pixels; no phone or laptop portrait is that close
  const setLod = (n) => { if (S.lod === n) return; S.lod = n; S.skinM.geometry.setIndex(S.lods[n][0]); S.inG.setIndex(S.lods[n][1]); let t = 0; S.scene.traverse((o) => { if (o.isMesh && o.geometry.index && !o.name.startsWith('hair')) t += o.geometry.index.count / 3; }); stats.triangles = Math.round(t); };
  const view = { cx: 0, cy: 0, height: 0 };
  const frame = (asp, H) => { // her camera: 127 cm away, level with her eyes. Wide screens 24 cm tall with the eyes a fifth down and the crown cropped; phones as wide as her hair
    const D = 121, wide = asp > .8, hgt = view.height || Math.max(24, 19.6 / asp); setLod(quality === 'high' || (quality !== 'low' && H / hgt > 62) ? 0 : 1); cam.aspect = asp; cam.fov = 2 * Math.atan(hgt / 2 / D) / RAD; const cy = view.height ? view.cy : 3.42 - hgt * (wide ? .29 : .13), eye = 3.42; // the picture is shifted, like a view camera
    cam.position.set(view.cx, eye, D + 6); cam.lookAt(view.cx, eye, 0); cam.updateProjectionMatrix(); cam.projectionMatrix.elements[9] = 2 * (cy - eye) / hgt * (D / (D + 6)); cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert(); cam.updateMatrixWorld(); S.mat.strand.uniforms.uPx.value = hgt / H; S.mat.back.uniforms.uAspect.value = asp; };
  build(); resize();

  const onLost = (e) => { e.preventDefault(); lost = true; }, onBack = () => { lost = false; const s = S; S = null; try { s.def.dispose(); s.r.dispose(); } catch { /* the context is gone anyway */ } build(); if (hair) inner.add(hair.object3D); hairShadow(); resize(); };
  const hairShadow = () => { const u = S.mat.skin.uniforms, o = hair?.skinOcclusion; u.uHairOn.value = o ? 1 : 0; u.uHairOcc.value = o ? o.texture : null; if (o) u.uHairCentre.value.copy(o.centre); };
  canvas.addEventListener('webglcontextlost', onLost); canvas.addEventListener('webglcontextrestored', onBack);
  const pacer = createPacer((s) => { scale = s; resize(); });
  if (fixedScale) { pacer.off(); scale = fixedScale; resize(); }
  const tongue = { t: 0, up: 0, out: 0 }, sh = new Float32Array(48), qH = new THREE.Quaternion(), m4 = new THREE.Matrix4(), m3 = new THREE.Matrix3(), e = new THREE.Euler(0, 0, 0, 'YXZ'), W = new Map();

  function render({ now = performance.now() / 1000, curves = {}, head: hd = {}, eyes = {} } = {}) {
    if (disposed || lost || !S || (globalThis.document?.hidden && !preserve)) { pacer.reset(); return; } pacer.frame(now); stats.fps = pacer.fps; stats.held = pacer.held;
    const yaw = clamp(hd.yaw || 0, -60, 60), pitch = clamp(hd.pitch || 0, -40, 40), roll = clamp(hd.roll || 0, -40, 40), ey = clamp(eyes.yaw || 0, -40, 40), ep = clamp(eyes.pitch || 0, -40, 30);
    e.set(-pitch * RAD, yaw * RAD, -roll * RAD); qH.setFromEuler(e); headBone.quaternion.copy(qH); headBone.updateMatrixWorld(); m4.makeRotationFromQuaternion(qH); m3.setFromMatrix4(m4);
    const an = 2 * Math.acos(clamp(qH.w, -1, 1)), sn = Math.sqrt(Math.max(0, 1 - qH.w * qH.w)); S.shared.uRotV.value.set(qH.x, qH.y, qH.z).multiplyScalar(sn > 1e-6 ? an / sn : 0);
    mapCurves(curves, ey, ep, W, h);
    { const k = Math.min(1, now - tongue.t > 0 ? 1 - Math.exp(-(now - tongue.t) / .035) : 1); tongue.t = now; tongue.up += (clamp(curves.tongueUp || 0, 0, 1) - tongue.up) * k; tongue.out += (clamp(curves.tongueOut || 0, 0, 1) - tongue.out) * k; const jaw = W.get('jawOpen') || 0; W.set('tongueUp', tongue.up * Math.min(1.9, .9 + 2.2 * jaw)); W.set('tongueOut', tongue.out); }
    const G = m4.makeRotationFromEuler(new THREE.Euler(-ep * RAD, ey * RAD, 0, 'YXZ')), dir = new THREE.Vector3(0, 0, 1).applyMatrix4(G);
    [S.mat.eyeL, S.mat.eyeR].forEach((m, i) => { m.uniforms.uG.value.setFromMatrix4(G); S.def.uniforms.uEyeD.value[i].copy(dir); probe.lidLines(i, W, m.uniforms.uLidU.value, m.uniforms.uLidL.value); });
    S.shared.uMouW.value = probe.mouthLines(W, S.shared.uMouU.value, S.shared.uMouL.value);
    S.mat.inside.uniforms.uOpen.value = ss(.02, .45, (W.get('jawOpen') || 0) + .5 * (W.get('mouthFunnel') || 0) + .3 * (W.get('mouthSmile_L') || 0)); const w = (k) => W.get(k) || 0; S.mat.skin.uniforms.uBrow.value.set(w('browDown_L'), w('browDown_R'), Math.max(w('browInnerUp_L'), w('browInnerUp_R')), Math.max(w('browOuterUp_L'), w('browOuterUp_R'))); for (const [i, s] of ['_L', '_R'].entries()) { S.mat.skin.uniforms.uFold.value.setComponent(i, 1 - Math.exp(-2.4 * (.8 * w('mouthSmile' + s) + .5 * w('cheekSquint' + s)))); S.mat.skin.uniforms.uFold.value.setComponent(i + 2, 1 - Math.exp(-2.2 * (w('mouthSmile' + s) + .5 * w('noseSneer' + s) + .5 * w('mouthUpperUp' + s) + .35 * w('jawOpen')))); }
    S.mat.skin.uniforms.uFlush.value = .25 * (W.get('mouthSmile_L') || 0);
    hair?.update?.(now, qH);
    S.r.info.reset(); S.def.run(W, m3, studioSH(sh, m3.elements)); S.lens.draw(S.scene, cam, now); stats.scale = +scale.toFixed(2); stats.bytes = bytes; stats.drawCalls = S.r.info.render.calls;
  }
  onProgress?.(1);
  return { render, resize, stats, headBone: inner, camera: cam, look,
    /** cm from between her eyes to the camera: where she looks to meet yours */
    viewer: [0, 0, 118],
    /** 'auto' | 'high' | 'low': how finely the head is cut; may change at any time */
    setQuality(q) { quality = q; resize(); },
    mountHair(o) { if (hair) inner.remove(hair.object3D); hair = o; if (o) inner.add(o.object3D); hairShadow(); },
    setHairColour(c) { hairCol = [...c]; S?.mat.strand.uniforms.uHair.value.set(...hairCol).multiplyScalar(.9); },
    /** frame a crop: centre and height in cm (tests and close-ups); no argument returns to the portrait */
    frame(o) { view.height = o?.height || 0; view.cx = o?.cx || 0; view.cy = o?.cy || 0; resize(); },
    lipGap: (curves) => probe.lipGap(curves),
    dispose() { disposed = true; canvas.removeEventListener('webglcontextlost', onLost); canvas.removeEventListener('webglcontextrestored', onBack); S.def.dispose(); for (const k in S.tex) S.tex[k]?.dispose(); for (const k in S.mat) S.mat[k].dispose(); S.lens.dispose(); S.r.dispose(); S = null; }, _state: () => S };
}
