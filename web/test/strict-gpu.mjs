// Real phones return garbage where the GLSL standard says "undefined"; software WebGL is forgiving and hides it.
// This makes the browser unforgiving: every undefined operation gives NaN, and any NaN pixel turns magenta.
//   node tools/build.mjs && flock /tmp/amanda-gl.lock node test/strict-gpu.mjs --run [--loose]
// Fails on any magenta pixel, and compares the picture with the ordinary one.
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { execSync } from 'node:child_process'
import { extname, join, resolve } from 'node:path'
if (!process.argv.includes('--run')) process.exit(0)
const root = resolve(import.meta.dirname, '..'), dist = join(root, process.env.DIST ?? 'dist'), out = join(root, 'work/strict')
mkdirSync(out, { recursive: true })
const { chromium } = createRequire(join(execSync('npm root -g').toString().trim(), 'x.js'))('playwright')
const T = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.mp3': 'audio/mpeg' }
const http = createServer((q, s) => { const p = new URL(q.url, 'http://x').pathname, f = join(dist, p === '/' ? 'index.html' : p); if (!f.startsWith(dist) || !existsSync(f)) return s.writeHead(404).end(); s.setHeader('content-type', T[extname(f)] ?? 'application/octet-stream').end(readFileSync(f)) })
await new Promise((r) => http.listen(0, r))

function strict() {
  const F = ['float', 'vec2', 'vec3', 'vec4'], C = ['x', 'y', 'z', 'w'], n = (i) => C.slice(0, i + 1)
  const each = (t, i, f) => i ? `${t}(${n(i).map(f).join(',')})` : f('')
  const at = (v, c) => c ? `${v}.${c}` : v
  let lib = '\nfloat sNaN(){ return uintBitsToFloat(0x7fc00000u); }\nfloat s1pow(float x,float y){ return x<0.||(x==0.&&y<=0.)?sNaN():pow(x,y); } float s1ss(float a,float b,float x){ return a>=b?sNaN():smoothstep(a,b,x); } float s1sqrt(float x){ return x<0.?sNaN():sqrt(x); } float s1inv(float x){ return x<=0.?sNaN():inversesqrt(x); } float s1log2(float x){ return x<=0.?sNaN():log2(x); } float s1log(float x){ return x<=0.?sNaN():log(x); } float s1acos(float x){ return abs(x)>1.?sNaN():acos(x); } float s1asin(float x){ return abs(x)>1.?sNaN():asin(x); } float s1atan(float y,float x){ return x==0.&&y==0.?sNaN():atan(y,x); }\n'
  F.forEach((t, i) => {
    lib += `${t} s_pow(${t} x,${t} y){ return ${each(t, i, (c) => `s1pow(${at('x', c)},${at('y', c)})`)}; }\n`
    lib += `${t} s_smoothstep(${t} a,${t} b,${t} x){ return ${each(t, i, (c) => `s1ss(${at('a', c)},${at('b', c)},${at('x', c)})`)}; }\n`
    if (i) lib += `${t} s_smoothstep(float a,float b,${t} x){ return s_smoothstep(${t}(a),${t}(b),x); }\n${t} s_normalize(${t} v){ return dot(v,v)<=0.?${t}(sNaN()):normalize(v); }\n`
    for (const f of ['sqrt', 'log2', 'log', 'acos', 'asin']) lib += `${t} s_${f}(${t} x){ return ${each(t, i, (c) => `s1${f}(${at('x', c)})`)}; }\n`
    lib += `${t} s_inversesqrt(${t} x){ return ${each(t, i, (c) => `s1inv(${at('x', c)})`)}; }\n`
  })
  lib += 'float s_atan(float y,float x){ return s1atan(y,x); } float s_atan(float x){ return atan(x); }\n'
  const P = WebGL2RenderingContext.prototype, was = P.shaderSource
  P.shaderSource = function (sh, src) {
    if (!src.startsWith('#version 300 es')) src = '#version 300 es\n' + src
    const frag = this.getShaderParameter(sh, this.SHADER_TYPE) === this.FRAGMENT_SHADER
    // the library goes in before the first function or declaration that follows the preamble's precision lines
    const at = src.lastIndexOf('precision highp int;') + 20
    if (at > 20) {
      const body = src.slice(at).replace(/\b(pow|smoothstep|sqrt|log2|log|acos|asin|atan|inversesqrt|normalize)\s*\(/g, 's_$1(')
      src = src.slice(0, at) + lib + body.replace(/vec3 amTone\(vec3 c\)\s*\{/, (m) => m + ' if(any(isnan(c))||any(isinf(c))) return vec3(sNaN()); ')
      if (frag && /pc_fragColor/.test(src)) {
        const i = src.lastIndexOf('void main'); const name = 'inner_main'
        src = src.slice(0, i) + src.slice(i).replace(/void main\s*\(\s*(void)?\s*\)/, `void ${name}()`) + `\nvoid main(){ ${name}(); if(any(isnan(pc_fragColor))) { pc_fragColor=vec4(1.,0.,1.,1.); } }\n`
      }
    }
    window.strictCount = (window.strictCount ?? 0) + 1
    return was.call(this, sh, src)
  }
}
const b = await chromium.launch(), res = {}, loose = process.argv.includes('--loose')
for (const mode of loose ? ['loose'] : ['loose', 'strict']) {
  const p = await b.newPage({ viewport: { width: 390, height: 844 } }); const errs = []
  p.on('console', (m) => { if (!/GPU stall/.test(m.text()) && (m.type() === 'error' || /shader|GL_|program/i.test(m.text()))) errs.push(m.text().slice(0, 700)) }); p.on('pageerror', (e) => errs.push(e.message))
  if (mode === 'strict') await p.addInitScript(strict)
  await p.goto(`http://127.0.0.1:${http.address().port}/`)
  await p.waitForFunction(() => document.body.dataset.stage && document.body.dataset.stage !== 'loading', null, { timeout: 60000 })
  await p.waitForTimeout(2500)
  for (const when of ['still', 'talking']) {
  if (when === 'talking') { await p.click('#hello'); await p.waitForTimeout(2500) }
  const png = await p.screenshot(); writeFileSync(join(out, `${mode}-${when}.png`), png)
  res[`${mode}-${when}`] = await p.evaluate(async (u) => { const i = new Image(); i.src = u; await i.decode(); const c = new OffscreenCanvas(i.width, i.height).getContext('2d'); c.drawImage(i, 0, 0); const d = c.getImageData(0, 0, i.width, i.height).data; let magenta = 0, dark = 0; for (let k = 0; k < d.length; k += 4) { if (d[k] > 150 && d[k + 2] > 150 && d[k + 1] < Math.min(d[k], d[k + 2]) - 60) magenta++; if (d[k] + d[k + 1] + d[k + 2] < 12) dark++ } return { magenta, dark, shaders: window.strictCount } }, 'data:image/png;base64,' + png.toString('base64'))
  }
  if (errs.length) { console.log(mode, 'errors', errs.slice(0, 4)); process.exitCode = 1 }
  await p.close()
}
await b.close(); http.close(); console.log(JSON.stringify(res))
if (!loose && (['still', 'talking'].some((w) => res['strict-' + w].magenta > 0 || res['strict-' + w].dark > 200 || !res['strict-' + w].shaders))) { console.log('FAIL: undefined maths reaches the picture, see work/strict/'); process.exitCode = 1 }
