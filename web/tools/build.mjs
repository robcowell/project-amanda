// Bundles the trial page into web/dist: index.html, app.js, embed.js, trial.json, assets/.
//
//   node tools/build.mjs [--stub=face,voice] [--server] [--no-minify] [--out=dir]
//
// A part whose src/<part>/index.js does not exist yet is replaced by a placeholder from
// src/app/stubs, which the build and the page's Test readings both name.

import { build } from 'esbuild'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const LIMIT = 5e6
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const flag = (n) => args.find((a) => a === `--${n}` || a.startsWith(`--${n}=`))
const out = resolve(root, flag('out')?.split('=')[1] ?? 'dist')
const forced = new Set(flag('stub')?.split('=')[1]?.split(',') ?? [])
const PARTS = ['face', 'hair', 'voice']

const real = (part) => join(root, 'src', part, 'index.js')
const stubs = PARTS.filter((p) => forced.has(p) || !existsSync(real(p)))

rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

const minify = !flag('no-minify')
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
await build({ ...common, format: 'iife', entryPoints: [join(root, 'src/app/embed.js')], outfile: join(out, 'embed.js') })

const css = (await build({ entryPoints: [join(root, 'src/app/app.css')], minify, write: false, logLevel: 'warning' })).outputFiles[0].text
writeFileSync(join(out, 'index.html'), readFileSync(join(root, 'src/app/index.html'), 'utf8')
  .replace('<!--STYLE-->', () => `<style>${css}</style>`)
  .replace('<!--SCRIPT-->', '<script type="module" src="app.js"></script>'))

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
for (const [name, o] of Object.entries(main.metafile.outputs)) if (o.entryPoint) walk(name)
const eagerNames = new Set([...eager].map((n) => relative(out, resolve(n))))
for (const n of Object.keys(main.metafile.outputs)) { const r = relative(out, resolve(n)); if (!eagerNames.has(r)) later.add(r) }
later.add('embed.js')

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
