// ARKit names in, the rig's own weights out. Lids follow the eyes here and nowhere else.
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const PAIRS = { browInnerUp: 1, cheekPuff: 1, cheekRaiser: 1 };
export function mapCurves(c, yaw, pitch, W, h) {
  W.clear(); for (const k in c) { const v = c[k]; if (!(v > 0) || k.startsWith('eyeLook') || k.startsWith('_')) continue; const x = clamp(v); if (PAIRS[k]) { W.set(k + '_L', Math.max(W.get(k + '_L') || 0, x)); W.set(k + '_R', Math.max(W.get(k + '_R') || 0, x)); } else W.set(k, Math.max(W.get(k) || 0, x)); }
  // mouthClose is a plain weight (0.8 of the jaw shuts the lips); more than that and they would pass through each other
  const jaw = W.get('jawOpen') || 0, mc = W.get('mouthClose') || 0; if (mc) W.set('mouthClose', Math.min(mc, jaw * .80 + .5 * (W.get('mouthFunnel') || 0) + .2 * ((W.get('mouthLowerDown_L') || 0) + (W.get('mouthUpperUp_L') || 0)) + .05));
  // a smile reaches the eyes: it narrows them, whatever else asked them to be wide; and a silent one keeps the lips together until it is a big one
  const busy = jaw + (W.get('mouthLowerDown_L') || 0) + (W.get('mouthFunnel') || 0) + (W.get('mouthRollLower') || 0) + (W.get('mouthPucker') || 0) + (W.get('mouthStretch_L') || 0);
  for (const s of ['_L', '_R']) { const sm = W.get('mouthSmile' + s) || 0; if (!sm) continue; const joy = clamp(sm * 2.4) * clamp(.35 + 1.5 * (W.get('cheekSquint' + s) || 0));
    if (W.get('eyeWide' + s)) W.set('eyeWide' + s, W.get('eyeWide' + s) * (1 - .9 * joy)); W.set('eyeSquint' + s, clamp((W.get('eyeSquint' + s) || 0) + .15 * sm + .25 * joy));
    W.set('cheekSquint' + s, clamp((W.get('cheekSquint' + s) || 0) * (1 + .5 * joy)));
    const quiet = clamp(sm * 4) * (1 - smooth(.05, .22, busy)); if (quiet > 0) { if (W.get('mouthUpperUp' + s)) W.set('mouthUpperUp' + s, W.get('mouthUpperUp' + s) * (1 - clamp(sm * 4) * (1 - smooth(.04, .30, busy)))); if (s === '_R' && jaw) W.set('mouthClose', Math.max(W.get('mouthClose') || 0, jaw * .80 * quiet)); } }
  for (const s of ['_L', '_R']) { // gaze moves the lids: the upper one rides on the cornea
    const inn = (s === '_L' ? -yaw : yaw) / 35, up = pitch / 30, bl = clamp(W.get('eyeBlink' + s) || 0), free = 1 - bl;
    if (inn > 0) W.set('eyeLookIn' + s, clamp(inn) * free); else if (inn < 0) W.set('eyeLookOut' + s, clamp(-inn) * free);
    if (up > 0) W.set('eyeLookUp' + s, clamp(up) * free); else if (up < 0) W.set('eyeLookDown' + s, clamp(-pitch / 35) * free);
    if (bl) { W.set('eyeBlink' + s, bl * (1 + (h.blinkK - 1) * bl)); for (const k of ['eyeWide', 'eyeSquint']) if (W.get(k + s)) W.set(k + s, W.get(k + s) * free); }
  }
  return W;
}
