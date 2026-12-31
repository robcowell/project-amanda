// ARKit names in, the rig's own weights out. Lids follow the eyes here and nowhere else.
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const PAIRS = { browInnerUp: 1, cheekPuff: 1, cheekRaiser: 1 };
export function mapCurves(c, yaw, pitch, W, h) {
  W.clear(); for (const k in c) { const v = c[k]; if (!(v > 0) || k.startsWith('eyeLook') || k.startsWith('_')) continue; const x = clamp(v); if (PAIRS[k]) { W.set(k + '_L', Math.max(W.get(k + '_L') || 0, x)); W.set(k + '_R', Math.max(W.get(k + '_R') || 0, x)); } else W.set(k, Math.max(W.get(k) || 0, x)); }
  // mouthClose is a plain weight (0.8 of the jaw shuts the lips); more than that and they would pass through each other
  const jaw = W.get('jawOpen') || 0, mc = W.get('mouthClose') || 0; if (mc) W.set('mouthClose', Math.min(mc, jaw * .80 + .5 * (W.get('mouthFunnel') || 0) + .2 * ((W.get('mouthLowerDown_L') || 0) + (W.get('mouthUpperUp_L') || 0)) + .05));
  for (const s of ['_L', '_R']) { // gaze moves the lids: the upper one rides on the cornea
    const inn = (s === '_L' ? -yaw : yaw) / 35, up = pitch / 30, bl = clamp(W.get('eyeBlink' + s) || 0), free = 1 - bl;
    if (inn > 0) W.set('eyeLookIn' + s, clamp(inn) * free); else if (inn < 0) W.set('eyeLookOut' + s, clamp(-inn) * free);
    if (up > 0) W.set('eyeLookUp' + s, clamp(up) * free); else if (up < 0) W.set('eyeLookDown' + s, clamp(-pitch / 35) * free);
    if (bl) { W.set('eyeBlink' + s, bl * (1 + (h.blinkK - 1) * bl)); for (const k of ['eyeWide', 'eyeSquint']) if (W.get(k + s)) W.set(k + s, W.get(k + s) * free); }
  }
  return W;
}
