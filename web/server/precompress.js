// Writes .br and .gz beside every file in the build worth compressing, at full strength, so
// a server that has just woken up does not spend its first seconds doing it.
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'
import { loadConfig } from './config.js'
import { compressible, walk } from './static.js'

const root = path.resolve(process.argv[2] ?? loadConfig().staticDir)
let before = 0
let after = 0
for (const name of await walk(root)) {
  if (!compressible(name)) continue
  const file = path.join(root, name)
  const body = await readFile(file)
  if (body.length < 1024) continue
  const small = brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: body.length } })
  before += body.length
  after += Math.min(small.length, body.length)
  if (small.length >= body.length) continue
  await writeFile(`${file}.br`, small)
  await writeFile(`${file}.gz`, gzipSync(body, { level: 9 }))
}
console.log(`${(before / 1e6).toFixed(2)} MB -> ${(after / 1e6).toFixed(2)} MB in ${root}`)
