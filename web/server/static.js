// The built page. Files are found by looking the path up in a list made by walking the
// folder, so a request can never name anything outside it.
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readFile, readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { brotliCompress, constants, gzip } from 'node:zlib'

const TYPES = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8', json: 'application/json', map: 'application/json', webmanifest: 'application/manifest+json',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon',
  ktx2: 'image/ktx2', glb: 'model/gltf-binary', gltf: 'model/gltf+json', wasm: 'application/wasm', bin: 'application/octet-stream',
  onnx: 'application/octet-stream', mp3: 'audio/mpeg', m4a: 'audio/mp4', opus: 'audio/ogg', ogg: 'audio/ogg', wav: 'audio/wav', webm: 'audio/webm',
  woff2: 'font/woff2', txt: 'text/plain; charset=utf-8', md: 'text/plain; charset=utf-8',
}
const PACKED = /^(html|m?js|css|json|map|webmanifest|svg|glb|gltf|wasm|bin|onnx|txt|md|wav)$/
// A build hash in the name (`app-K3J2H1AB.js`, `face.9f8e7d6c.bin`) means the bytes never change.
// Upper case with a digit, or hex: an ordinary word of eight letters must not count.
const HASHED = /[-.](?=[A-Z0-9]*\d)[A-Z0-9]{8,}\.|[-.](?=[0-9a-f]*\d)[0-9a-f]{8,}\./
const LIVE_COMPRESS_MAX = 4 * 1024 * 1024

export const extension = name => path.extname(name).slice(1).toLowerCase()
export const compressible = name => PACKED.test(extension(name))
const br = promisify(brotliCompress)
const gz = promisify(gzip)

export async function walk(root, folder = '') {
  const found = []
  const entries = await readdir(path.join(root, folder), { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const name = folder ? `${folder}/${entry.name}` : entry.name
    if (entry.isDirectory()) found.push(...await walk(root, name))
    else if (entry.isFile()) found.push(name)
  }
  return found
}

export function createStatic(root, { frameAncestors }) {
  let files = null
  let listedAt = 0
  const list = async () => {
    listedAt = Date.now()
    const names = await walk(root)
    const all = new Set(names)
    files = new Map(names.filter(name => !(/\.(br|gz)$/.test(name) && all.has(name.slice(0, -3)))).map(name =>
      [`/${name}`, { name, br: all.has(`${name}.br`), gz: all.has(`${name}.gz`), packed: new Map() }]))
  }

  /** The file's details, refreshed if a build has replaced it. */
  async function look(entry) {
    const info = await stat(path.join(root, entry.name)).catch(() => null)
    if (!info?.isFile()) return false
    if (entry.mtime !== info.mtimeMs || entry.size !== info.size) {
      const hash = createHash('sha256')
      for await (const chunk of createReadStream(path.join(root, entry.name))) hash.update(chunk)
      Object.assign(entry, { mtime: info.mtimeMs, size: info.size, tag: hash.digest('base64url').slice(0, 20), packed: new Map() })
    }
    return true
  }

  /** Compressed once per version of the file: ideally by the build, else here on first use. */
  function pack(entry, encoding) {
    if (!entry.packed.has(encoding)) {
      const file = path.join(root, entry.name)
      entry.packed.set(encoding, (async () => {
        if (entry[encoding]) {
          const ready = await stat(`${file}.${encoding}`).catch(() => null)
          if (ready && ready.mtimeMs >= entry.mtime) return { file: `${file}.${encoding}`, size: ready.size }
        }
        if (entry.size < 1024 || entry.size > LIVE_COMPRESS_MAX) return null
        const body = await readFile(file)
        const small = encoding === 'br'
          ? await br(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } })
          : await gz(body, { level: 6 })
        return small.length < body.length ? { body: small, size: small.length } : null
      })().catch(() => null))
    }
    return entry.packed.get(encoding)
  }

  return async function serve(req, res) {
    if (!files) await list()
    let pathname
    try { pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname) } catch { pathname = '' }
    if (pathname.endsWith('/')) pathname += 'index.html'
    let entry = files.get(pathname)
    // A new build may have added it; look again, but not for every bad request.
    if ((!entry || !await look(entry)) && Date.now() - listedAt > 1000) { await list(); entry = files.get(pathname) }
    if (!entry || !await look(entry)) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
      return res.end('Not found\n')
    }

    const type = extension(entry.name)
    const headers = {
      'content-type': TYPES[type] ?? 'application/octet-stream',
      'cache-control': HASHED.test(path.basename(entry.name)) ? 'public, max-age=31536000, immutable'
        : type === 'html' ? 'no-cache'
          // The embed script and unhashed assets: quick to update, never slow to load.
          : 'public, max-age=300, stale-while-revalidate=86400',
      'x-content-type-options': 'nosniff',
      // Public files, meant to be used from other sites.
      'access-control-allow-origin': '*',
      'cross-origin-resource-policy': 'cross-origin',
    }
    if (type === 'html') {
      headers['content-security-policy'] = `frame-ancestors ${frameAncestors}; object-src 'none'; base-uri 'none'`
      headers['referrer-policy'] = 'strict-origin-when-cross-origin'
    }

    let source = { file: path.join(root, entry.name), size: entry.size }
    let status = 200
    let range
    let tag = entry.tag
    if (compressible(entry.name)) {
      headers.vary = 'accept-encoding'
      const accepted = String(req.headers['accept-encoding'] ?? '')
      const encoding = !req.headers.range && (/\bbr\b(?!;q=0(?![.]))/.test(accepted) ? 'br' : /\bgzip\b(?!;q=0(?![.]))/.test(accepted) ? 'gz' : null)
      const packed = encoding && await pack(entry, encoding)
      if (packed) {
        source = packed
        tag += encoding
        headers['content-encoding'] = encoding === 'gz' ? 'gzip' : 'br'
      }
    } else headers['accept-ranges'] = 'bytes' // Safari will not play audio without it

    headers.etag = `"${tag}"`
    if (String(req.headers['if-none-match'] ?? '').split(/\s*,\s*/).includes(headers.etag)) {
      res.writeHead(304, headers)
      return res.end()
    }
    const asked = headers['accept-ranges'] && /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '')
    if (asked && (asked[1] || asked[2])) {
      const start = asked[1] ? Number(asked[1]) : Math.max(0, entry.size - Number(asked[2]))
      const end = asked[1] && asked[2] ? Math.min(Number(asked[2]), entry.size - 1) : entry.size - 1
      if (start > end) {
        res.writeHead(416, { 'content-range': `bytes */${entry.size}` })
        return res.end()
      }
      range = { start, end }
      status = 206
      headers['content-range'] = `bytes ${start}-${end}/${entry.size}`
    }
    headers['content-length'] = range ? range.end - range.start + 1 : source.size
    res.writeHead(status, headers)
    if (req.method === 'HEAD') return res.end()
    if (source.body) return res.end(source.body)
    const stream = createReadStream(source.file, range)
    stream.on('error', () => res.destroy())
    res.on('close', () => stream.destroy())
    stream.pipe(res)
  }
}
