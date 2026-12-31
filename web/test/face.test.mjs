import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { parse } from '../src/face/decode.js';
import { buildTopology } from '../src/face/topology.js';
import { createProbe } from '../src/face/probe.js';
import { mapCurves } from '../src/face/curvemap.js';
import { createPacer } from '../src/face/pace.js';

const gz = readFileSync(new URL('../assets/face/face.bin.gz', import.meta.url)), F = parse(new Uint8Array(gunzipSync(gz))), probe = createProbe(F), T = buildTopology(F);

test('the mesh file stays inside its budget', () => assert.ok(gz.length < 1.02e6, `${gz.length} bytes`));
test('the skin has no holes except at the neck', () => {
  for (const mesh of [[T.tri, T.triIn], [T.triLo, T.triInLo]]) {                       // the fine and the light one; a T joint would show as an open edge
  const P = T.apply(F.pos, 3), E = new Map(); for (const t of mesh) for (let i = 0; i < t.length; i += 3) for (let j = 0; j < 3; j++) { const a = T.vid[t[i + j]], b = T.vid[t[i + (j + 1) % 3]], k = a < b ? a * 1e6 + b : b * 1e6 + a; E.set(k, (E.get(k) || 0) + 1); }
  for (const [k, c] of E) if (c !== 2) assert.ok(P[Math.floor(k / 1e6) * 3 + 1] < -9, 'open edge above the neck'); }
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

test('resolution follows what the device can draw, and only that', () => {
  const run = (cost, seconds, cap = 60, p = null, t0 = 1) => { let s = p?.s ?? 1, t = t0; const me = p || { log: [] }; me.pacer ||= createPacer((v) => { me.s = v; me.log.push(v); }); me.s ??= 1; while (t < t0 + seconds) { me.pacer.frame(t); t += Math.max(1 / cap, Math.ceil(cost(me.s) * cap - 1e-6) / cap); } me.t = t; return me; };
  const quick0 = () => run(() => .006, 10);
  const lowPower = run(() => .004, 60, 30); assert.equal(lowPower.s, 1, 'held to 30 by the system: full size stays'); assert.ok(lowPower.log.length <= 4, `${lowPower.log}`);
  const crawl = run((s) => .02 + .9 * s * s, 60); assert.ok(crawl.s <= .5001, `a device at one frame a second gets the small picture, got ${crawl.s}`);
  const mid = run((s) => .024 * s * s, 60); assert.ok(mid.s < .85 && mid.s > .6, `24 ms at full size settles where it fits, got ${mid.s}`);
  const heavy = run(() => .045, 30); assert.equal(heavy.s, 1); assert.ok(heavy.pacer.held && !quick0().pacer.held, 'slow whatever the size: says so, so that hair can go');
  const quick = run(() => .006, 30); assert.equal(quick.log.length, 0);
  const later = run(() => .006, 200, 60, crawl, crawl.t); assert.equal(later.s, 1, 'comes back when the load has gone');
  const p = createPacer(() => assert.fail('one hiccup must not cost resolution')); for (let i = 0, t = 1; i < 600; i++) p.frame(t += i % 90 === 0 ? .6 : 1 / 60);
});

test('smiles at the strengths the app uses: lips together in silence, the eyes join in, and lids still meet on a blink', () => {
  const smile = (s, extra = {}) => ({ mouthSmile_L: s, mouthSmile_R: s, cheekSquint_L: s, cheekSquint_R: s, eyeSquint_L: s * .45, eyeSquint_R: s * .45, ...extra }), W = new Map(), N = new Map(), U = new Float32Array(9), L = new Float32Array(9);
  const keen = { jawOpen: .03, mouthUpperUp_L: .11, mouthUpperUp_R: .13, eyeWide_L: .2, eyeWide_R: .2 };                       // what "enthusiastic" adds
  for (const s of [.25, .35, .45, .6]) for (const x of [{}, keen]) assert.ok(probe.lipGap(smile(s, x)) <= .02, `smile ${s}: ${probe.lipGap(smile(s, x))}`);
  assert.ok(probe.lipGap(smile(.45, { jawOpen: .2 })) > .2, 'speech still opens a smiling mouth');
  const height = (c) => { mapCurves(c, 0, 0, W, F.h); probe.lidLines(0, W, U, L); return U[4] - L[4]; };
  assert.ok(height(smile(.35)) < height({}) * .92 && height(smile(.45, keen)) < height({}), 'cheeks narrow the eyes'); assert.ok(height(smile(.6)) > height({}) * .45, 'but do not shut them');
  for (const e of [0, 1]) { mapCurves(smile(.5, { eyeBlink_L: 1, eyeBlink_R: 1 }), 0, 0, W, F.h); probe.lidLines(e, W, U, L); for (let k = 1; k < 8; k++) assert.ok(U[k] - L[k] < .035, `eye ${e} point ${k}: ${U[k] - L[k]}`); }
  let last = null; for (let j = 0; j <= .3; j += .004) { const g = probe.lipGap(smile(.45, { jawOpen: j, mouthUpperUp_L: .12, mouthUpperUp_R: .12 })); assert.ok(last === null || Math.abs(g - last) < .06, `the seal lets go smoothly: ${last} to ${g} at jaw ${j.toFixed(3)}`); last = g; }
});
