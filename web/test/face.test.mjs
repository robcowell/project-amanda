import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { parse } from '../src/face/decode.js';
import { buildTopology } from '../src/face/topology.js';
import { createProbe } from '../src/face/probe.js';
import { mapCurves } from '../src/face/curvemap.js';

const gz = readFileSync(new URL('../assets/face/face.bin.gz', import.meta.url)), F = parse(new Uint8Array(gunzipSync(gz))), probe = createProbe(F), T = buildTopology(F);

test('the mesh file stays inside its budget', () => assert.ok(gz.length < 1.02e6, `${gz.length} bytes`));
test('the skin has no holes except at the neck', () => {
  const P = T.apply(F.pos, 3), E = new Map(); for (const t of [T.tri, T.triIn]) for (let i = 0; i < t.length; i += 3) for (let j = 0; j < 3; j++) { const a = T.vid[t[i + j]], b = T.vid[t[i + (j + 1) % 3]], k = a < b ? a * 1e6 + b : b * 1e6 + a; E.set(k, (E.get(k) || 0) + 1); }
  for (const [k, c] of E) if (c !== 2) assert.ok(P[Math.floor(k / 1e6) * 3 + 1] < -9, 'open edge above the neck');
});
test('lips are closed at rest and for p, b, m at any jaw height', () => {
  assert.ok(probe.lipGap({}) <= .01, `rest ${probe.lipGap({})}`);
  for (const j of [.05, .1, .25, .5, .8, 1]) assert.ok(probe.lipGap({ jawOpen: j, mouthClose: j }) <= .02, `jaw ${j}: ${probe.lipGap({ jawOpen: j, mouthClose: j })}`);
  assert.ok(probe.lipGap({ mouthPress_L: 1, mouthPress_R: 1 }) < probe.lipGap({}), 'pressing closes further');
});
test('the jaw opens them, more with more jaw', () => { const g = [.1, .3, .6, 1].map((j) => probe.lipGap({ jawOpen: j })); assert.ok(g[0] > .1 && g[1] > g[0] && g[2] > g[1] && g[3] > 2.2, g.join()); });
test('lids meet on a blink, whatever the eyes do', () => {
  const U = new Float32Array(9), L = new Float32Array(9), W = new Map();
  for (const [y, p] of [[0, 0], [40, 0], [-40, 0], [0, 30], [0, -40], [30, -30]]) for (const e of [0, 1]) { mapCurves({ eyeBlink_L: 1, eyeBlink_R: 1 }, y, p, W, F.h); probe.lidLines(e, W, U, L); for (let k = 1; k < 8; k++) assert.ok(U[k] - L[k] < .035, `eye ${e} gaze ${y},${p} at ${k}: ${(U[k] - L[k]).toFixed(3)}`); mapCurves({}, 0, 0, W, F.h); probe.lidLines(e, W, U, L); assert.ok(U[4] - L[4] > .35, 'open at rest'); }
});
test('gaze moves the lids once: eyeLook curves from outside are ignored', () => { const a = new Map(), b = new Map(); mapCurves({ eyeLookUp_L: 1 }, 0, 0, a, F.h); mapCurves({}, 0, 0, b, F.h); assert.deepEqual([...a], [...b]); mapCurves({}, 20, 0, a, F.h); assert.ok(a.get('eyeLookOut_L') > 0 && a.get('eyeLookIn_R') > 0, 'towards her left'); });

test('texture coordinates survive packing: face on tile one, scalp and neck on tile two', () => { let lo = 9, hi = -9, two = 0; for (let i = 0; i < F.uv.length; i += 2) { lo = Math.min(lo, F.uv[i]); hi = Math.max(hi, F.uv[i]); two += F.uv[i] > 1.0025; } assert.ok(lo >= 0 && hi <= 2 && two > 1000, `${lo} ${hi} ${two}`); });
