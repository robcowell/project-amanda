import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path';
import { decodeHair, buildLocks, buildRibbons } from '../src/hair/decode.js'; import { buildAtlas, STRIPS } from '../src/hair/atlas.js'; import { HairSpring } from '../src/hair/spring.js';
const dir = path.join(import.meta.dirname, '../assets/hair'), file = fs.readFileSync(path.join(dir, 'hair.bin')), data = decodeHair(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
const locks = buildLocks(data), strands = buildRibbons(data), yaw = a => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];

test('hair fits its size and triangle budget', () => {
  const bytes = file.length + fs.statSync(path.join(dir, 'skin-occlusion.png')).size;
  assert.ok(bytes < 700e3, `${bytes} bytes`); const tris = locks.triangles + strands.triangles + data.v.kIdx.length / 3; assert.ok(tris < 120e3, `${tris} triangles`);
});
test('indices and strips are in range, directions are unit length', () => {
  for (const g of [locks, strands]) { let m = 0; for (const i of g.idx) m = Math.max(m, i); assert.ok(m < g.pos.length / 3); }
  for (let i = 0; i < locks.nor.length; i += 4) { const l = Math.hypot(locks.nor[i], locks.nor[i + 1], locks.nor[i + 2]); assert.ok(l > 118 && l < 129, `normal ${l}`); }
  for (let i = 0; i < data.v.cInfo.length; i += 3) assert.ok(data.v.cInfo[i] < STRIPS);
});
test('no strand hangs in front of the eyes or mouth', () => {
  const { origin: o, extent } = data.meta, k = extent / 65535, P = data.v.rPos; let n = 0;
  for (let i = 0; i < P.length; i += 3) { const x = P[i] * k + o[0], y = P[i + 1] * k + o[1], z = P[i + 2] * k + o[2]; if (z > 7 && Math.abs(x) < 4.8 && y < 5.5 && y > -6) n++; }
  assert.equal(n, 0);
});
test('a lower quality level draws fewer whole strands', () => { const h = buildRibbons(data, .5); assert.equal(h.strands, Math.floor(strands.strands / 2)); assert.equal(h.triangles, h.strands * (data.meta.ribPoints - 1) * 2); });
test('the strand atlas is the same everywhere and keeps its coverage in the small mips', () => {
  const a = buildAtlas(256, 128), b = buildAtlas(256, 128); assert.deepEqual(a.mips[0].data, b.mips[0].data);
  const mean = m => { let s = 0; for (let i = 3; i < m.data.length; i += 4) s += m.data[i]; return s / (m.data.length / 4); };
  assert.ok(Math.abs(mean(a.mips[0]) - mean(a.mips[4])) < 3); assert.equal(a.mips.at(-1).width, 1);
});
test('loose hair trails a turn, comes back, and never blows up', () => {
  const s = new HairSpring(); s.update(0, yaw(0)); let peak = 0;
  for (let i = 1; i <= 240; i++) { s.update(i / 60, yaw(i < 12 ? i / 12 * .5 : .5)); peak = Math.max(peak, Math.abs(s.lag[1])); }
  assert.ok(peak > .05 && peak <= s.maxLag + 1e-9, `peak ${peak}`); assert.ok(Math.abs(s.lag[1]) < .01, `settled ${s.lag[1]}`);
  s.update(100, yaw(-1)); assert.deepEqual(s.lag, [0, 0, 0]);                  // tab was hidden
  for (let i = 0; i < 400; i++) { s.update(100 + i * .3, yaw(i % 2)); assert.ok(s.lag.every(Number.isFinite) && Math.hypot(...s.lag) <= s.maxLag + 1e-9); }
});
test('gravity follows a tilted head', () => { const s = new HairSpring(); s.update(0, [0, 0, Math.sin(.15), Math.cos(.15)]); assert.ok(Math.abs(s.lean[0]) > .2 && Math.abs(s.lean[0]) < .45); });
test('the baked key shadow still matches the studio light', () => {
  const nums = (t) => t.split(',').map(Number), read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
  const a = nums(/key=\[([^\]]+)\]/.exec(read('../tools/hair/head.py'))[1]), b = nums(/dir: \[([^\]]+)\]/.exec(read('../src/face/light.js'))[1]), l = (v) => Math.hypot(...v);
  const deg = Math.acos(Math.min(1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / l(a) / l(b))) * 57.2958; assert.ok(deg < 20, `${deg} degrees apart: rebuild the hair`);
});
