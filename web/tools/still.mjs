// Photographs her for the first second of the page: the pose she opens in, drawn by our own
// renderer from the assets and code as they are now. Run it after her looks change:
//
//   node tools/still.mjs          (about half a minute; build.mjs --still does it first)
//
// Writes src/app/look/: tall.webp for phones, wide.webp for everything wider, and look.json with
// the page's background colours, taken from the picture, and how the pictures line up with the
// live one. build.mjs leaves the pictures out when look.json no longer matches what they show:
// a still of somebody else would be worse than none.

import { createHash } from 'node:crypto'
import { execFileSync, execSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { extname, join, relative, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..'), look = join(root, 'src/app/look')
const TALL = 0.42, WIDE = 2.2          // width over height: no phone is taller, few windows are wider
const SIZE = { tall: [720, 0.78], wide: [1700, 0.72] }   // pixels across, and webp quality

/** What she looks like depends on these files and nothing else. */
export function lookOf() {
  const sum = createHash('sha256')
  for (const dir of ['src/face', 'src/hair', 'assets/face', 'assets/hair']) {
    const at = join(root, dir)
    if (!existsSync(at)) continue
    for (const f of readdirSync(at, { recursive: true }).sort()) if (statSync(join(at, f)).isFile() && !/\.(md|txt)$/.test(f)) sum.update(`${dir}/${f}`).update(readFileSync(join(at, f)))
  }
  return sum.digest('hex').slice(0, 16)
}

async function main() {
  const made = lookOf(), dist = join(root, 'work/app/still-dist')
  execFileSync(process.execPath, [join(root, 'tools/build.mjs'), '--no-still', `--out=${relative(root, dist)}`], { stdio: ['ignore', 'ignore', 'inherit'] })
  if (lookOf() !== made) throw new Error('Her files changed while the page was being built. Run this again.')
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.mp3': 'audio/mpeg' }
  const http = createServer((q, s) => {
    const p = new URL(q.url, 'http://x').pathname, f = join(dist, p === '/' ? 'index.html' : p)
    if (!f.startsWith(dist) || !existsSync(f)) return s.writeHead(404).end()
    s.setHeader('content-type', TYPES[extname(f)] ?? 'application/octet-stream').end(readFileSync(f))
  })
  await new Promise((r) => http.listen(0, '127.0.0.1', r))
  const { chromium } = createRequire(join(execSync('npm root -g').toString().trim(), 'x.js'))('playwright')
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
  try {
    const shoot = async (width, aspect) => {
      const page = await browser.newPage({ viewport: { width, height: Math.round(width / aspect) } })
      page.on('pageerror', (e) => { throw e })
      await page.goto(`http://127.0.0.1:${http.address().port}/?test&still`)
      await page.waitForSelector('body[data-stage=ready]', { timeout: 90000 })
      await page.waitForTimeout(700)
      return { page, png: await page.screenshot() }
    }
    const tall = await shoot(720, TALL), wide = await shoot(1800, WIDE)

    // Where a high and a low point on her land at several window shapes: 0 is the top edge, 1 the bottom.
    const shapes = [TALL, 0.46, 0.5, 0.56, 0.7, 1, 1.6, WIDE]
    const seen = []
    for (const a of shapes) {
      await tall.page.setViewportSize({ width: Math.round(600 * a), height: 600 })
      seen.push(await tall.page.evaluate(() => {
        window.dispatchEvent(new Event('resize'))
        const { camera: c } = window.amandaTest.face, by = (m, v) => [0, 1, 2, 3].map((i) => m[i] * v[0] + m[4 + i] * v[1] + m[8 + i] * v[2] + m[12 + i] * v[3])
        const at = (y) => { const p = by(c.projectionMatrix.elements, by(c.matrixWorldInverse.elements, [0, y, 0, 1])); return (1 - p[1] / p[3]) / 2 }
        const c2 = document.getElementById('amanda')
        return { aspect: c2.clientWidth / c2.clientHeight, high: at(5), low: at(-8) }
      }))
    }
    // Phones fit her width, wide windows her height, and one point stays put. That is what lets a
    // single picture, cropped by `object-fit: cover`, line up at every shape. Check it still holds.
    const [t0] = seen, w0 = seen.at(-1), tallest = (t0.low - t0.high) / t0.aspect, height = w0.low - w0.high
    const turn = height / tallest
    const other = seen[2], k = other.aspect / t0.aspect, still = (other.high - t0.high * k) / (1 - k)
    let worst = 0
    for (const s of seen) for (const y of ['high', 'low']) {
      const q = s.aspect / t0.aspect, guess = s.aspect < turn ? still * (1 - q) + t0[y] * q : w0[y]
      worst = Math.max(worst, Math.abs(guess - s[y]))
    }
    if (!(worst < 0.004)) throw new Error(`The framing rule has changed: the still would sit ${(worst * 100).toFixed(1)}% off the live picture. See "framing" in tools/still.mjs.`)

    const encode = (png, [across, quality]) => tall.page.evaluate(async ([url, across, quality]) => {
      const i = new Image(); i.src = url; await i.decode()
      const w = across, h = Math.round(across * i.height / i.width), c = new OffscreenCanvas(w, h), g = c.getContext('2d')
      g.imageSmoothingQuality = 'high'; g.drawImage(i, 0, 0, w, h)
      const hex = (x, y) => { const d = g.getImageData(x, Math.min(h - 6, Math.max(0, y - 3)), 6, 6).data, s = [0, 0, 0]; for (let k = 0; k < d.length; k += 4) for (let j = 0; j < 3; j++) s[j] += d[k + j] / 36; return '#' + s.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('') }
      const b = new Uint8Array(await (await c.convertToBlob({ type: 'image/webp', quality })).arrayBuffer())
      return { b64: btoa(Array.from(b, (v) => String.fromCharCode(v)).join('')), edge: [0.02, 0.35, 0.7].map((y) => hex(3, Math.round(h * y))) }
    }, [`data:image/png;base64,${png.toString('base64')}`, across, quality])
    const T = await encode(tall.png, SIZE.tall), W = await encode(wide.png, SIZE.wide)

    mkdirSync(look, { recursive: true })
    writeFileSync(join(look, 'tall.webp'), Buffer.from(T.b64, 'base64'))
    writeFileSync(join(look, 'wide.webp'), Buffer.from(W.b64, 'base64'))
    writeFileSync(join(look, 'look.json'), JSON.stringify({ of: made, turn: +turn.toFixed(4), fixed: +(still * 100).toFixed(2), sky: T.edge }, null, 2) + '\n')
    console.log(`still pictures: tall ${(T.b64.length * 0.75 / 1000).toFixed(0)} KB, wide ${(W.b64.length * 0.75 / 1000).toFixed(0)} KB, within ${(worst * 100).toFixed(2)}% of the live framing, sky ${T.edge.join(' ')}`)
  } finally { await browser.close(); http.close() }
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) await main()
