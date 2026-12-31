import { LIGHT_GLSL } from '../face/light.js';
// Shared GLSL. Three passes: scalp tint (blended), locks (alpha-to-coverage), single strands (blended).
const VCOMMON = /* glsl */`
uniform vec3 uOrigin, uCentre, uLag, uLean; uniform float uExtent, uTime;
vec3 unq(vec3 q){ return uOrigin + q * uExtent; }
uniform sampler2D uSkinMap; uniform vec2 uHang;
// how far from the skull centre the skin is in direction d (blue of the skin map)
float skinAt(vec3 d){ return texture2D(uSkinMap, vec2(atan(d.x, d.z) / 6.2831853 + .5, asin(clamp(d.y, -1., 1.)) / 3.1415927 + .5)).b * 14. + 4.; }
// Hanging hair swings as one body, more the further down it is; flex is extra give for loose single hairs. Then it is kept off the skin.
vec3 sway(vec3 p, float flex, float seed){
  float h = 1. - smoothstep(uHang.x, uHang.y, p.y); float k = (h * (.4 + .6 * h) + flex * .35) * (.86 + .28 * seed);
  if(k < .003) return p;
  vec3 r = p - uCentre, d = cross(uLag, r) * k + uLean * k * 4.5;
  d += vec3(sin(uTime * 1.1 + seed * 5. + p.y * .35), 0., cos(uTime * .83 + seed * 4. + p.y * .3)) * .03 * k;
  vec3 q = r + d; float l = length(q); vec3 n = q / l; float room = min(length(r) - skinAt(normalize(r)), .30);  // it may come as close as it already was, or 3 mm
  return uCentre + n * max(l, mix(0., skinAt(n) + max(room, .06), min(1., dot(d, d) * 400.)));
}`;
const SHADE = /* glsl */`${LIGHT_GLSL}
uniform vec3 uRim, uRootCol, uTipCol, uShine; uniform float uSpec, uGloss;
float hash1(float n){ return fract(sin(n * 91.345) * 47453.5453); }
float lobe(vec3 T, vec3 H, float e){ float d = dot(T, H); float s = sqrt(max(0., 1. - d * d)); return smoothstep(-1., -.15, d) * pow(s, e); }
// T runs root to tip, N out of the head. id and deep come from the strand atlas; ao and sun are baked per vertex.
vec3 hairShade(vec3 T, vec3 N, vec3 V, float id, float deep, float ao, float sun, float along){
  float tint = hash1(floor(id * 97.));
  vec3 base = mix(uRootCol, uTipCol, smoothstep(.0, .8, along) * .8 + .2 * tint) * (.60 + .80 * id);
  float a = ao * mix(.28, 1., deep), s = sun * mix(.40, 1., deep), nv = clamp(dot(N, V), 0., 1.);
  // body colour: the studio's irradiance, with the big key taken out and put back through the baked shadow
  float tl = dot(T, uKeyDir), fibre = sqrt(max(0., 1. - tl * tl)), nl = dot(N, uKeyDir);
  vec3 all = amDiffuse(normalize(N + V * .25)), key = uKeyCol * clamp((nl + .3) / 1.3, 0., 1.);
  vec3 c = base * (max(all - key, all * .25) * a + key * (fibre * .5 + .5) * s);
  // highlights: a pale one off the cuticle nudged to the root, a coloured one from inside nudged to the tip
  float jit = (id - .5) * .36, vis = smoothstep(-.2, .5, nl), spark = .35 + 1.3 * hash1(floor(id * 61.) + 5.);
  vec3 H = normalize(uKeyDir + V), sheen = sqrt(base);
  float r1 = lobe(normalize(T + N * (-.11 + jit)), H, 95. * uGloss), r2 = lobe(normalize(T + N * (.15 + jit * 1.5)), H, 14. * uGloss);
  c += uKeyCol * uSpec * vis * s * (uShine * r1 * spark + mix(base, vec3(dot(base, vec3(.4))), .2) * sheen * 2.3 * r2 * spark);
  for(int i = 1; i < 3; i++){ vec3 L = uAmDir[i], h = normalize(L + V); float v = clamp(dot(N, L) * .7 + .3, 0., 1.); c += uAmCol[i] * uSpec * a * v * (uShine * .27 * lobe(normalize(T + N * (-.09 + jit)), h, 40.) + base * .45 * lobe(normalize(T + N * (.13 + jit)), h, 10.)); }
  // light from behind comes through the thin edge of the hair
  float rim = pow(max(0., 1. - nv), 2.2);
  for(int i = 4; i < 6; i++) c += uAmCol[i] * base * sheen * 2.2 * rim * mix(.3, 1., a) * exp(2.5 * (dot(-V, uAmDir[i]) - 1.));
  return c + uRim * rim * a * (base * .5 + .012);
}`;
const OUT = 'gl_FragColor = amFinish(gl_FragColor.rgb, gl_FragColor.a);';
export const CAP_VS = /* glsl */`${VCOMMON}
attribute vec3 nor; attribute vec2 ex; varying vec3 vN, vR; varying vec2 vE;
void main(){ vec3 p = unq(position); vR = p; vE = ex; vN = normalize(mat3(modelMatrix) * nor); gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`;
export const CAP_FS = /* glsl */`precision highp float; varying vec3 vN, vR; varying vec2 vE; uniform float uCap; uniform vec3 uScalp; ${SHADE}
float h3(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float n3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
void main(){ float d = vE.x * 3. - .5; float n = n3(vR * 1.7) * .5 + n3(vR * 5.) * .3;
  float pt = vE.y * (.75 + .5 * n);
  float a = max(smoothstep(.55, 1.7, d + (n - .4) * 1.1), smoothstep(.15, .9, d) * min(1., pt * 1.4)) * uCap; // well behind the hairline, except along the parting
  vec3 c = uRootCol * (.45 + .3 * clamp(dot(normalize(vN), uKeyDir), 0., 1.)) * amDiffuse(normalize(vN));
  c = mix(c, uScalp * amDiffuse(normalize(vN)) * .62, min(pt, .62));
  gl_FragColor = vec4(c, a); ${OUT} }`;
export const CARD_VS = /* glsl */`${VCOMMON}
attribute vec4 nor, tan, ex; varying vec2 vUv; varying vec3 vN, vT, vB, vW; varying vec4 vE; varying float vS;
void main(){ vec3 p = sway(unq(position), ex.w, nor.w); vec4 w = modelMatrix * vec4(p, 1.); vW = w.xyz; mat3 M = mat3(modelMatrix);
  vN = M * nor.xyz; vT = M * tan.xyz; vB = cross(vN, vT); vUv = uv; vE = ex; vS = nor.w; gl_Position = projectionMatrix * viewMatrix * w; }`;
export const CARD_FS = /* glsl */`precision highp float; varying vec2 vUv; varying vec3 vN, vT, vB, vW; varying vec4 vE; varying float vS;
uniform sampler2D uAtlas; uniform float uHash, uCount; ${SHADE}
void main(){ vec4 t = texture2D(uAtlas, vUv); float id = fract(t.r * .85 + vS * .15);
  float strip = floor(vUv.x * ${STRIPS_()}.); float d = vE.z * 3. - .5;                        // cm inside the hairline
  float a = t.a * smoothstep(.0, .55, d - t.r * mix(1.1, .8, step(1.5, strip)) + .22);           // every strand starts at its own place
  a = clamp((a - .5) * 1.25 + .5, 0., 1.) * step(.02, a);
  a = clamp(a + (hash1(floor(vS * 63.) + 3.) - .5) * .22 * smoothstep(.05, .3, a) * (1.-smoothstep(.8,1.,a)), 0., 1.);
  if(uHash > .5){ float h = fract(52.9829189 * fract(dot(gl_FragCoord.xy + vS * 37., vec2(.06711056, .00583715)))); if(a < h) discard; a = 1.; }
  else if(a < .03) discard;
  if(uCount > .5){ gl_FragColor = vec4(.0625); return; }
  vec3 V = normalize(cameraPosition - vW), N = normalize(vN); if(dot(N, V) < 0.) N = reflect(N, V) * .5 + N * .5 + V * .1;
  vec3 T = normalize(vT + vB * (t.b - .5) * 1.1);
  gl_FragColor = vec4(hairShade(T, normalize(N), V, id, t.g, vE.x, vE.y, vUv.y), a); ${OUT} }`;
export const RIB_VS = /* glsl */`${VCOMMON}
attribute vec4 tan, ex, info; uniform float uPx; varying vec3 vN, vT, vW; varying vec4 vC; varying vec2 vX; varying float vAl;
void main(){ float t = ex.z, side = sign(tan.w), hw = info.x * .02 * (1. - .55 * t); vec3 p = sway(unq(position), ex.w, info.z);
  vec4 w = modelMatrix * vec4(p, 1.); vec3 T = normalize(mat3(modelMatrix) * tan.xyz), V = cameraPosition - w.xyz; float dist = length(V); V /= dist;
  float px = uPx * dist, core = max(hw, px * .5), e = core + px * .5; vec3 S = normalize(cross(T, V)); w.xyz += S * side * e;
  vAl = min(1., hw / core * 1.3) * (1.-smoothstep(.72,1.,t)) * mix(.30, 1., smoothstep(0., .22, t)); vX = vec2(side * e, core) / px; vT = T; vN = normalize(mat3(modelMatrix) * (p - uCentre)); vW = w.xyz;
  vC = vec4(ex.x, ex.y, t, info.y); gl_Position = projectionMatrix * viewMatrix * w; }`;
export const RIB_FS = /* glsl */`precision highp float; varying vec3 vN, vT, vW; varying vec4 vC; varying vec2 vX; varying float vAl; uniform float uCount; ${SHADE}
void main(){ float a = vAl * clamp(vX.y + .5 - abs(vX.x), 0., 1.);  // a pixel-wide tent, so a thin strand never beads
  if(a < .01) discard; if(uCount > .5){ gl_FragColor = vec4(.0625); return; }
  vec3 V = normalize(cameraPosition - vW); gl_FragColor = vec4(hairShade(normalize(vT), normalize(vN), V, vC.w, .92, vC.x, vC.y, vC.z), a); ${OUT} }`;
// what the hair takes from the light on her skin, for the face shader
export const SKIN_OCCLUSION_GLSL = /* glsl */`
uniform sampler2D uHairOcc; uniform vec3 uHairCentre;
// rest-space position -> x: ambient left, y: key light left, z: 1 where the scalp is under hair
vec3 hairOcclusion(vec3 rest){ vec3 d = normalize(rest - uHairCentre); return texture2D(uHairOcc, vec2(atan(d.x, d.z) / 6.2831853 + .5, asin(clamp(d.y, -1., 1.)) / 3.1415927 + .5)).rgb; }
`;
function STRIPS_() { return 8; }
