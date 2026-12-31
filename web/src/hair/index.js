// Amanda's hair. See README.md in this folder for how it is built and what it needs from the renderer.
import * as THREE from 'three';
import { buildAtlas } from './atlas.js';
import { decodeHair, buildLocks, buildRibbons } from './decode.js';
import { HairSpring } from './spring.js';
import { lightUniforms } from '../face/light.js';
import * as GL from './shaders.js';
export { SKIN_OCCLUSION_GLSL } from './shaders.js';

const lin = h => { const c = new THREE.Color(h); return new THREE.Vector3(c.r, c.g, c.b); };
export async function createHair({ assetBase = 'assets/', quality = 1, coverage = 'msaa', colour = {} } = {}) {
  const base = assetBase.replace(/\/?$/, '/') + 'hair/', get = async n => { const r = await fetch(base + n); if (!r.ok) throw new Error(`${n}: ${r.status}`); return r; };
  const loading = Promise.all([get('hair.bin').then(r => r.arrayBuffer()), new THREE.TextureLoader().loadAsync(base + 'skin-occlusion.png')]); loading.catch(() => {});
  const at = buildAtlas(), [buf, occ] = await loading; // draw the atlas while the file is on its way
  const data = decodeHair(buf), { meta, v } = data, A = (a, n, norm = true) => new THREE.BufferAttribute(a, n, norm);
  occ.colorSpace = THREE.NoColorSpace; occ.wrapS = THREE.RepeatWrapping; occ.generateMipmaps = false; occ.minFilter = THREE.LinearFilter;

  const tex = new THREE.DataTexture(at.mips[0].data, at.width, at.height, THREE.RGBAFormat);
  tex.mipmaps = at.mips; tex.generateMipmaps = false; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.anisotropy = 4; tex.needsUpdate = true;

  const u = { ...lightUniforms, // the studio is shared: move a light and the hair follows
    uOrigin: { value: new THREE.Vector3(...meta.origin) }, uExtent: { value: meta.extent }, uCentre: { value: new THREE.Vector3(...meta.centre) },
    uLag: { value: new THREE.Vector3() }, uLean: { value: new THREE.Vector3() }, uTime: { value: 0 }, uPx: { value: .0003 }, uAtlas: { value: tex }, uHash: { value: coverage === 'hash' ? 1 : 0 }, uCount: { value: 0 }, uCap: { value: .93 }, uScalp: { value: new THREE.Vector3(.33, .225, .185) },
    uRim: { value: new THREE.Vector3(.8, .84, .9) },
    uRootCol: { value: lin(colour.root || '#0f0c0e') }, uTipCol: { value: lin(colour.tip || '#231c1f') }, uSpec: { value: 1 }, uShine: { value: new THREE.Vector3(.125, .14, .16) }, uSkinMap: { value: occ }, uHang: { value: new THREE.Vector2(-7.5, 5.5) }, uGloss: { value: 1 },
  };
  const M = (vs, fs, o) => new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: fs, uniforms: u, side: THREE.DoubleSide, ...o });
  const geo = (attrs, idx) => { const g = new THREE.BufferGeometry(); for (const k in attrs) g.setAttribute(k, attrs[k]); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 3, 0), 24); return g; };
  const object3D = new THREE.Group(); object3D.name = 'hair'; const add = (g, m, order, name) => { const x = new THREE.Mesh(g, m); x.renderOrder = order; x.name = name; x.frustumCulled = false; object3D.add(x); return x; };
  const cap = add(geo({ position: A(v.kPos, 3), nor: A(v.kNor, 4), ex: A(v.kEx, 2) }, v.kIdx), M(GL.CAP_VS, GL.CAP_FS, { transparent: true, depthWrite: false, side: THREE.FrontSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -8 }), 2.9, 'hair-cap');
  const lk = buildLocks(data), cards = add(geo({ position: A(lk.pos, 3), uv: A(lk.uv, 2), nor: A(lk.nor, 4), tan: A(lk.tan, 4), ex: A(lk.ex, 4) }, lk.idx), M(GL.CARD_VS, GL.CARD_FS, { alphaToCoverage: coverage !== 'hash' }), 3, 'hair-locks');
  cards.material.transparent = true; Object.assign(cards.material, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }); // after the skin, but opaque where it lands
  const rb = buildRibbons(data, quality);
  const strands = add(geo({ position: A(rb.pos, 3), tan: A(rb.tan, 4), ex: A(rb.ex, 4), info: A(rb.info, 4) }, rb.idx), M(GL.RIB_VS, GL.RIB_FS, { transparent: true, depthWrite: false }), 6, 'hair-strands');
  const size = new THREE.Vector2(); strands.onBeforeRender = (r, s, cam) => { r.getDrawingBufferSize(size); const t = r.getRenderTarget(); u.uPx.value = 2 / (cam.projectionMatrix.elements[5] * (t ? t.height : size.y)) ; };
  const spring = new HairSpring(), q = [0, 0, 0, 1];
  return {
    object3D, uniforms: u, parts: { cap, cards, strands }, meta,
    meanColour: [u.uTipCol.value.x * .8, u.uTipCol.value.y * .8, u.uTipCol.value.z * .8], // linear, for face.setHairColour
    skinOcclusion: { texture: occ, centre: u.uCentre.value.clone(), glsl: GL.SKIN_OCCLUSION_GLSL },
    update(now, head) { if (head) { q[0] = head.x; q[1] = head.y; q[2] = head.z; q[3] = head.w; } spring.update(now, q); u.uLag.value.set(...spring.lag); u.uLean.value.set(...spring.lean); u.uTime.value = now % 1000; },
    /** 0..1 at any time: how many of the single strands to draw. The locks themselves always stay. */
    setQuality(q) { strands.geometry.setDrawRange(0, Math.floor(rb.strands * Math.min(1, Math.max(.1, q))) * (meta.ribPoints - 1) * 6); },
    stats: { triangles: v.kIdx.length / 3 + lk.triangles + rb.triangles, draws: 3, bytes: buf.byteLength, strands: rb.strands },
    dispose() { object3D.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); tex.dispose(); occ.dispose(); },
  };
}
