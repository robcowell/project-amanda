import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { wordStarts } from '../src/app/captions.js'
import { createLips } from '../src/app/lips.js'
import { createThinning } from '../src/app/thin.js'
import { createMeter } from '../src/app/meter.js'

const read = (p) => readFileSync(new URL(`../src/app/${p}`, import.meta.url), 'utf8')

test('caption words start in order, inside the phrase, and use real times when there are any', () => {
  const words = 'Well, I suppose so.'.split(' ')
  const starts = wordStarts(words, { durationMs: 1000 })
  assert.equal(starts[0], 0)
  assert.ok(starts.every((t, i) => t < 1000 && (!i || t > starts[i - 1])))
  assert.deepEqual(wordStarts(['a', 'b'], { track: { words: [{ t0: 5 }, { t0: 90 }] } }), [5, 90])
})

test('the meter counts drawn frames, and a hidden page is not a slow one', () => {
  const m = createMeter()
  let t = 0
  for (let i = 0; i < 60 * 8; i++) m.frame(t += 1000 / 60)
  assert.ok(Math.abs(m.average - 60) < 1.5, String(m.average))
  const lowest = m.lowest
  m.frame(t += 60000)
  for (let i = 0; i < 120; i++) m.frame(t += 1000 / 60)
  assert.ok(m.lowest >= lowest - 1.5)
  for (let i = 0; i < 60; i++) m.frame(t += 1000 / 20)
  assert.ok(m.lowest < 25)
})

test('the page keeps the host’s rules', () => {
  const html = read('index.html')
  assert.match(html, /^<!DOCTYPE html>/)
  const about = /<title>Meet Amanda<\/title>\s*<meta name="claude:search" content="([^"]+)">/.exec(html)[1]
  assert.ok(about.length < 600, `${about.length} characters`)
  assert.match(html, /viewport-fit=cover/)
  assert.match(read('app.css'), /safe-area-inset-top/)
  assert.doesNotMatch(html + read('app.css'), /https?:\/\//, 'nothing from another host')
  assert.match(html, /<strong>AI<\/strong>/)
  const { greeting } = JSON.parse(read('trial.json'))
  const near = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
  assert.ok(JSON.parse(near('assets/voice/greetings.json')).lines.some((l) => l.text === greeting), 'the greeting is not one she has the sound of')
  assert.ok(near('server/config.js').includes(greeting), 'our server would tell Claude she opened with other words')
})

test('the mouth settles after her last word, and lets go when she is cut off', () => {
  const track = { durationMs: 100, sample: (ms) => ({ jawOpen: ms < 100 ? 0.4 : Math.max(0, 0.4 - (ms - 100) / 500) }) }
  const lips = createLips()
  assert.equal(lips.at(track, 90, 1).jawOpen, 0.4)
  lips.ended(track)
  const seen = [1.02, 1.1, 1.2, 1.5, 1.8, 2.2].map((t) => lips.at(null, undefined, t).jawOpen ?? 0)
  assert.ok(seen[0] > 0.35 && seen.at(-1) === 0 && seen.every((v, i) => !i || v <= seen[i - 1]), seen.join())
  const cut = createLips()
  cut.at(track, 50, 1)
  assert.ok(cut.at(null, undefined, 1.016).jawOpen > 0.25)
  assert.equal(cut.at(null, undefined, 1.6).jawOpen, undefined)
})

test('hair thins only when the picture is slow, has no resolution left, and it helps', () => {
  const rig = (fps) => {
    const r = { scale: 0.5, on: true, set: [], q: 1 }
    r.t = createThinning({ hair: { setQuality: (q) => { r.q = q; r.set.push(q) } }, scale: () => r.scale, active: () => r.on })
    r.run = (n, f = fps) => { for (let i = 0; i < n; i++) r.t.second(f(r.q)) }
    return r
  }
  const helps = rig((q) => 30 + (1 - q) * 25)
  helps.scale = 1; helps.run(20); assert.deepEqual(helps.set, [], 'the face goes first')
  helps.scale = 0.5; helps.on = false; helps.run(20); assert.deepEqual(helps.set, [], 'not before they talk')
  helps.on = true
  helps.run(3); helps.run(1, () => 60); helps.run(3); assert.deepEqual(helps.set, [], 'a short dip is let pass')
  helps.run(1); assert.deepEqual(helps.set, [0.75])
  helps.run(60); assert.deepEqual(helps.set, [0.75, 0.55, 0.4])
  const capped = rig(() => 30)
  capped.run(100); assert.deepEqual(capped.set, [0.75, 1], 'a phone saving power keeps her hair')
  createThinning({ hair: null, scale: () => 0.5 }).second(10)
})

test('cut off mid-vowel, her mouth closes from where it was', () => {
  const track = { durationMs: 4000, tailMs: 380, sample: (ms) => ({ jawOpen: ms < 3900 ? 0.5 : 0 }) }
  const lips = createLips()
  lips.at(track, 800, 1)
  lips.ended(null)
  const seen = [1.016, 1.05, 1.1, 1.5].map((t) => lips.at(null, undefined, t).jawOpen ?? 0)
  assert.ok(seen[0] > 0.35 && seen[1] > 0.15 && seen.at(-1) === 0, seen.join())
})
