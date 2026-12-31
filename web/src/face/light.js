// The studio: a handful of soft lights, fixed in the world. Skin, eyes and hair all read it from here.
// Each light is a spherical gaussian: a direction, a sharpness (higher = smaller source) and a colour.
import { Vector3, Matrix3 } from 'three';

export const LIGHTS = [                                                  // directions from unreal/Amanda/Scripts/build_lookdev_level.py, turned to our axes; strengths by eye against her picture
  { dir: [0.55, 0.29, 0.79], sharp: 6.4, col: [3.30, 3.26, 3.34] },    // key: a two metre soft source, picture right
  { dir: [-0.18, -0.14, 0.97], sharp: 6.4, col: [0.74, 0.79, 0.90] },  // fill: as large, by the lens, a quarter of the key, cooler
  { dir: [0.10, 1.00, 0.05], sharp: 1.6, col: [0.27, 0.30, 0.36] },    // open sky above
  { dir: [0.00, -0.95, 0.45], sharp: 1.8, col: [0.16, 0.15, 0.16] },   // what the floor gives back
  { dir: [-0.64, 0.33, -0.69], sharp: 9.0, col: [1.15, 1.22, 1.42] },  // rim, behind her on picture left
  { dir: [0.80, 0.25, -0.60], sharp: 5.0, col: [0.70, 0.78, 0.92] },   // pale sky behind her
];
const N = LIGHTS.length;
const nd = (d) => { const l = Math.hypot(...d); return d.map((x) => x / l); };
const Y = ([x, y, z]) => [.282095, .488603 * y, .488603 * z, .488603 * x, 1.092548 * x * y, 1.092548 * y * z, .315392 * (3 * z * z - 1), 1.092548 * x * z,
  .546274 * (x * x - y * y), .590044 * y * (3 * x * x - y * y), 2.890611 * x * y * z, .457046 * y * (5 * z * z - 1), .373176 * z * (5 * z * z - 3),
  .457046 * x * (5 * z * z - 1), 1.445306 * z * (x * x - y * y), .590044 * x * (x * x - 3 * y * y)];
const LMAX = [0, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3];
const lam = LIGHTS.map((l) => { // zonal integrals of exp(k(t-1)) against P0..P3
  const o = [0, 0, 0, 0], K = 400; for (let i = 0; i < K; i++) { const t = -1 + 2 * (i + .5) / K, g = Math.exp(l.sharp * (t - 1)) * 2 * Math.PI * 2 / K;
    o[0] += g; o[1] += g * t; o[2] += g * (1.5 * t * t - .5); o[3] += g * (2.5 * t * t * t - 1.5 * t); } return o; });

/** 16 RGB radiance coefficients, optionally with the lights turned into another frame (pass the head's rotation, 9 numbers column-major). */
export function studioSH(out, m) {
  out.fill(0);
  LIGHTS.forEach((l, i) => { let d = nd(l.dir); if (m) d = [m[0] * d[0] + m[1] * d[1] + m[2] * d[2], m[3] * d[0] + m[4] * d[1] + m[5] * d[2], m[6] * d[0] + m[7] * d[1] + m[8] * d[2]];
    const y = Y(d); for (let k = 0; k < 16; k++) for (let c = 0; c < 3; c++) out[k * 3 + c] += lam[i][LMAX[k]] * y[k] * l.col[c]; });
  return out;
}
const sh = studioSH(new Float32Array(48));
export const lightUniforms = {
  uAmSH: { value: Array.from({ length: 9 }, (_, i) => new Vector3(sh[i * 3], sh[i * 3 + 1], sh[i * 3 + 2])) },
  uAmDir: { value: LIGHTS.map((l) => new Vector3(...nd(l.dir))) },
  uAmCol: { value: LIGHTS.map((l) => new Vector3(...l.col)) },
  uAmSharp: { value: LIGHTS.map((l) => l.sharp) },
  uKeyDir: { value: new Vector3(...nd(LIGHTS[0].dir)) },
  uKeyCol: { value: new Vector3(...LIGHTS[0].col.map((c) => c * .22)) },
  uExposure: { value: 1.0 },
};
export const LIGHT_GLSL = /* glsl */`
uniform vec3 uAmSH[9]; uniform vec3 uAmDir[${N}]; uniform vec3 uAmCol[${N}]; uniform float uAmSharp[${N}];
uniform vec3 uKeyDir, uKeyCol; uniform float uExposure;
vec3 amDiffuse(vec3 n){
  return max(vec3(0.), uAmSH[0]*.282095 + .666667*.488603*(uAmSH[1]*n.y+uAmSH[2]*n.z+uAmSH[3]*n.x)
    + .25*(1.092548*(uAmSH[4]*n.x*n.y+uAmSH[5]*n.y*n.z+uAmSH[7]*n.x*n.z)+uAmSH[6]*.315392*(3.*n.z*n.z-1.)+uAmSH[8]*.546274*(n.x*n.x-n.y*n.y)));
}
vec3 amSpecDir(vec3 r, float rough){
  float a=max(rough*rough,.002), s=.5/(a*a); vec3 c=vec3(0.);
  for(int i=0;i<${N};i++){ float k=uAmSharp[i], w=k*s/(k+s); c+=uAmCol[i]*(w/k)*exp(w*(dot(r,uAmDir[i])-1.)); }
  return c;
}
vec3 amCurve(vec3 x){ return clamp((x*(2.43*x+.05))/(x*(2.36*x+.62)+.14),0.,1.); }
vec3 amTone(vec3 c){                                  // a soft film shoulder; highlights lose colour the way negative does
  c*=uExposure; float l=dot(c,vec3(.27,.60,.13)); c=mix(c,vec3(l),smoothstep(.7,3.5,l)*.45);
  c=amCurve(c*.86); c=mix(c,smoothstep(0.,1.,c),-.10);
  return pow(clamp(c,0.,1.),vec3(1./2.2));
}
vec4 amFinish(vec3 c, float a){ return vec4(amTone(c),a); }
`;
