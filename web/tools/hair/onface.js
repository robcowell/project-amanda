import { createFace } from '../../src/face/index.js'; import { createHair } from '../../src/hair/index.js';
let face, hair, clock = 1;
const root = () => { let o = hair.object3D; while (o.parent) o = o.parent; return o; };
window.init = async () => { const c = document.createElement('canvas'); c.style.cssText = 'width:390px;height:844px;display:block'; document.body.appendChild(c); face = await createFace(c, { assetBase: '/assets', preserve: true, fixedScale: 1 }); hair = await createHair({ assetBase: '/assets' }); face.mountHair(hair); face.setHairColour?.(hair.meanColour); window.c = c; return hair.stats; };
// options: yaw pitch roll curves eyes frame w h; only: hair parts to draw ([] = none); set: hair uniforms; debug: the skin shader's debug view; motion: frames of a head turn
window.shot = o => { const c = window.c; c.style.width = (o.w || 390) + 'px'; c.style.height = (o.h || 844) + 'px'; face.resize(); face.frame(o.frame); for (const k in hair.parts) hair.parts[k].visible = !o.only || o.only.includes(k); for (const k in o.set || {}) { const u = hair.uniforms[k]; u.value.set ? u.value.set(...o.set[k]) : u.value = o.set[k]; }
  root().traverse(x => { const u = x.material?.uniforms?.uDebug; if (u) u.value = o.debug || 0; });
  clock += 100; const n = o.motion || 1; for (let i = 0; i < n; i++) { const f = o.motion ? Math.min(1, i / 12) : 1; face.render({ now: clock + i / 60, curves: o.curves || {}, head: { yaw: (o.yaw || 0) * f, pitch: (o.pitch || 0) * f, roll: (o.roll || 0) * f }, eyes: o.eyes || {} }); } return c.toDataURL('image/png').slice(22); };
