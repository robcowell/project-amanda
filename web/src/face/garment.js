// Shoulders in a plain fine-knit crew neck, so a tall phone shows a person and not where the neck ends.
import * as THREE from 'three';
const SIDE = [[6.1, -12.0], [9.6, -13.3], [14.6, -15.6], [18.2, -18.8], [20.0, -26], [20.6, -48]], FRONT = [[4.7, -14.6], [5.8, -16.6], [7.6, -21.0], [9.3, -27], [9.6, -34], [8.8, -48]], BACK = [[5.3, -10.8], [7.0, -12.8], [8.8, -17.6], [9.6, -26], [9.6, -34], [9.2, -48]];
const at = (K, t, c) => { const x = Math.min(t, .9999) * (K.length - 1), i = Math.floor(x), f = x - i, k = (j) => K[Math.max(0, Math.min(K.length - 1, j))][c], a = k(i - 1), b = k(i), d = k(i + 1), e = k(i + 2); return b + .5 * f * (d - a + f * (2 * a - 5 * b + 4 * d - e + f * (3 * (b - d) + e - a))); };
export function garment() {
  const nu = 112, nv = 52, pos = [], uv = [], occ = [], ix = [], ss = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const v = j / nv, a = i / nu * Math.PI * 2, s = Math.sin(a), c = Math.cos(a), F = c > 0 ? FRONT : BACK;
    // v: 0 inside of the collar, .16 its band, then over the shoulder and down
    const w = s * s, band = v < .16, t = band ? 0 : (v - .16) / .84; let rx = at(SIDE, t, 0), rz = at(F, t, 0), y = at(SIDE, t, 1) * w + at(F, t, 1) * (1 - w), n = 0;
    if (band) { const k = v / .16, o = Math.sin(Math.min(1, k * 1.25) * 1.5708); n = -.34 + .40 * o - .10 * ss(.8, 1, k); y += 1.35 * Math.sin(k * Math.PI * .5 + .0) * (1 - k) * 1.6 - .9 * (1 - ss(0, .35, k)); rx -= .30 * (1 - k); rz -= .30 * (1 - k); }
    const fold = t * (.20 * Math.sin(a * 5 + t * 6) + .16 * Math.sin(a * 11 - t * 9 + 1)) * ss(.1, .5, t); rx += n + fold; rz += n + fold;
    pos.push(s * rx, y, c * rz - .2); uv.push(i / nu, v * 6); occ.push(band ? .30 + .55 * ss(0, .5, v / .16) : .70 + .30 * ss(0, .18, t)); }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; ix.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('occ', new THREE.Float32BufferAttribute(occ, 1)); g.setIndex(ix); g.computeVertexNormals(); return g;
}
