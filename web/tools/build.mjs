// Bundles the trial page into web/dist: index.html, app.js, embed.js, trial.json, assets/.
//
//   node tools/build.mjs [--still] [--stub=face,voice] [--server] [--no-minify] [--out=dir]
//
// --still photographs her again first (tools/still.mjs, needs Playwright): do it before publishing,
// whenever her face, hair or their code changed. An old still is left out, never shown.
//
// A part whose src/<part>/index.js does not exist yet is replaced by a placeholder from
// src/app/stubs, which the build and the page's Test readings both name.

import { build } from 'esbuild'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { lookOf } from './still.mjs'

const LIMIT = 5e6
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const flag = (n) => args.find((a) => a === `--${n}` || a.startsWith(`--${n}=`))
const out = resolve(root, flag('out')?.split('=')[1] ?? 'dist')
const forced = new Set(flag('stub')?.split('=')[1]?.split(',') ?? [])
const PARTS = ['face', 'hair', 'voice']

const real = (part) => join(root, 'src', part, 'index.js')
const stubs = PARTS.filter((p) => forced.has(p) || !existsSync(real(p)))

if (flag('still')) execFileSync(process.execPath, [join(root, 'tools/still.mjs')], { stdio: 'inherit' })
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

const minify = !flag('no-minify')

// Every colour behind her comes from her own picture, so a new background needs no edit here.
const lookDir = join(root, 'src/app/look'), lookFile = join(lookDir, 'look.json')
const look = existsSync(lookFile) ? JSON.parse(readFileSync(lookFile, 'utf8')) : null
const sky = look?.sky ?? ['#dce8f0', '#e9eef0', '#f6f3f1']
const paler = (hex, by) => '#' + [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16); return Math.round(v + (255 - v) * by).toString(16).padStart(2, '0') }).join('')
const isStill = look?.of === lookOf() && !stubs.includes('face') && !stubs.includes('hair') && !flag('no-still')
const common = { bundle: true, format: 'esm', target: ['es2022', 'safari16'], minify, legalComments: 'eof', logLevel: 'warning' }
const main = await build({
  ...common,
  entryPoints: { app: join(root, 'src/app/main.js') },
  outdir: out, splitting: true, chunkNames: 'chunk-[name]', metafile: true,
  define: { STUBS: JSON.stringify(stubs) },
  plugins: [{
    name: 'parts',
    setup(b) {
      b.onResolve({ filter: /^part:/ }, ({ path }) => {
        const part = path.slice(5)
        return { path: stubs.includes(part) ? join(root, 'src/app/stubs', `${part}.js`) : real(part) }
      })
    },
  }],
})
await build({ ...common, format: 'iife', entryPoints: [join(root, 'src/app/embed.js')], outfile: join(out, 'embed.js'), define: { SKY: JSON.stringify(sky[0]) } })

const css = (await build({ entryPoints: [join(root, 'src/app/app.css')], minify, write: false, logLevel: 'warning' })).outputFiles[0].text
const vars = `:root{--sky:${sky[0]};--sky-mid:${sky[1]};--sky-low:${sky[2]};--veil:${paler(sky[2], 0.72)};--fixed:${look?.fixed ?? 40}%}`

const trial = JSON.parse(readFileSync(join(root, 'src/app/trial.json'), 'utf8'))
if (flag('server')) trial.brain = 'server'
trial.compare = existsSync(join(root, 'assets/voice/compare/index.json'))
writeFileSync(join(out, 'trial.json'), JSON.stringify(trial, null, 2))

// What each part's folder in web/assets is for. Working files stay behind; files her first
// word does not wait for are counted apart. app-browser.mjs checks this against what a
// browser really fetches before the greeting.
const WORKING = /(^|\/)\.|\.md$|^hair\/audit\.json$|^face\/skull\.json$/
const LATER = /^voice\/(?!greetings\.json$|hello-)/
const files = (dir) => existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]) : []
const later = new Set()
for (const f of files(join(root, 'assets'))) {
  const name = relative(join(root, 'assets'), f)
  if (WORKING.test(name)) continue
  cpSync(f, join(out, 'assets', name))
  if (LATER.test(name)) later.add(join('assets', name))
}
// Code split off by import() waits until something asks for it.
const eager = new Set()
const walk = (name) => { if (eager.has(name)) return; eager.add(name); for (const i of main.metafile.outputs[name].imports) if (i.kind === 'import-statement') walk(i.path) }
// The entry itself splits off only what it needs at once, to have it arrive and run side by side.
for (const [name, o] of Object.entries(main.metafile.outputs)) if (o.entryPoint?.endsWith('app/main.js')) { walk(name); for (const i of o.imports) if (i.kind === 'dynamic-import') walk(i.path) }
const eagerNames = new Set([...eager].map((n) => relative(out, resolve(n))))
for (const n of Object.keys(main.metafile.outputs)) { const r = relative(out, resolve(n)); if (!eagerNames.has(r)) later.add(r) }
later.add('embed.js')

// ---- the page itself, last: it names what to fetch -------------------------------------------- //

// Asked for by the page's first bytes, not once the code has arrived and run. Each must be asked
// for here exactly as the code will ask, or it is fetched twice: app-browser.mjs checks that.
const needed = files(join(out, 'assets')).map((f) => relative(out, f)).filter((n) => !later.has(n) && !/\.txt$/.test(n))
const RANK = [/face\.bin/, /hair\.bin/, /./]
const rank = (n) => RANK.findIndex((r) => r.test(n))
const early = stubs.length ? [] : needed.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
const links = [
  ...[...eagerNames].filter((n) => n.endsWith('.js')).map((n) => `<link rel="modulepreload" href="${n}">`),
  '<link rel="preload" as="fetch" crossorigin href="trial.json">',
  ...early.map((n) => `<link rel="preload" as="${/\.png$/.test(n) ? 'image' : 'fetch'}" crossorigin href="${n}"${rank(n) < 2 ? ' fetchpriority="high"' : ''}>`),
]
let still = ''
if (isStill) {
  // The phone's is inside the page, so it is there with the first paint. Wide windows fetch theirs.
  cpSync(join(lookDir, 'wide.webp'), join(out, 'still-wide.webp'))
  later.add('still-wide.webp')
  still = `<picture><source media="(min-aspect-ratio: ${Math.round(look.turn * 1000)}/1000)" srcset="still-wide.webp"><img id="still" alt="" decoding="sync" fetchpriority="high" src="data:image/webp;base64,${readFileSync(join(lookDir, 'tall.webp')).toString('base64')}" onload="requestAnimationFrame(()=>performance.mark('amanda:still'))"></picture>`
} else if (!stubs.length && !flag('no-still')) console.warn(`NOTE: ${look ? 'her still picture is out of date' : 'there is no still picture of her'}, so the page opens without one. Run: node tools/build.mjs --still`)
writeFileSync(join(out, 'index.html'), readFileSync(join(root, 'src/app/index.html'), 'utf8')
  .replace('<!--STYLE-->', () => `${links.join('\n')}\n<style>${vars}${css}</style>`)
  .replace('<!--SKY-->', () => `<meta name="theme-color" content="${sky[0]}">`)
  .replace('<!--STILL-->', () => still)
  .replace('<!--SCRIPT-->', '<script type="module" src="app.js"></script>'))

const kb = (n) => `${(n / 1000).toFixed(1).padStart(8)} KB`
const totals = { raw: 0, gz: 0, br: 0 }
console.log(`${'file'.padEnd(38)}${'size'.padStart(11)}${'gzip'.padStart(11)}${'brotli'.padStart(11)}`)
for (const f of files(out).sort()) {
  const name = relative(out, f), data = readFileSync(f)
  // Pictures and packed files do not shrink again; a host sends whichever is smaller.
  const gz = Math.min(data.length, gzipSync(data, { level: 9 }).length)
  const br = Math.min(data.length, brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: data.length > 4e6 ? 9 : 11, [constants.BROTLI_PARAM_SIZE_HINT]: data.length } }).length)
  if (!later.has(name)) { totals.raw += statSync(f).size; totals.gz += gz; totals.br += br }
  console.log(`${name.padEnd(38)}${kb(data.length)}${kb(gz)}${kb(br)}${later.has(name) ? '  later' : ''}`)
}
console.log(`${'before her first word'.padEnd(38)}${kb(totals.raw)}${kb(totals.gz)}${kb(totals.br)}`)
if (stubs.length) console.log(`placeholders in use: ${stubs.join(', ')}`)
if (totals.gz > LIMIT) { console.error(`Over the ${LIMIT / 1e6} MB limit before her first word.`); process.exit(1) }
