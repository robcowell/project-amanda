// Which websites may use this server. This binds browsers only: anything that is not a
// browser can send any Origin it likes, which is what the spending limits are for.

const parse = value => {
  try {
    const url = new URL(value)
    return /^https?:$/.test(url.protocol) ? url.origin : null
  } catch { return null }
}

export function originPolicy({ allowedOrigins, publicOrigin }, warn = console.warn) {
  const own = publicOrigin && parse(publicOrigin)
  if (publicOrigin && !own) warn(`PUBLIC_ORIGIN=${publicOrigin} is not an address like https://example.com; ignored`)
  const exact = new Set(own ? [own] : [])
  const suffixes = []
  let any = false
  for (const entry of allowedOrigins.split(',').map(s => s.trim()).filter(Boolean)) {
    if (entry === '*') { any = true; continue }
    const wild = /^(https?):\/\/\*\.([a-z0-9.-]+\.[a-z0-9-]+)(:\d+)?$/i.exec(entry)
    if (wild) suffixes.push({ scheme: `${wild[1].toLowerCase()}://`, tail: `.${wild[2].toLowerCase()}${wild[3] ?? ''}`, source: entry })
    else if (parse(entry) && !entry.includes('*')) exact.add(parse(entry))
    else warn(`ALLOWED_ORIGINS: "${entry}" is not an address like https://example.com; ignored`)
  }

  return {
    any,
    /** `origin` and `host` are the request's headers. A missing Origin is refused: browsers
     *  always send one on a POST and on a WebSocket. */
    allows(origin, host) {
      if (!origin) return false
      if (any) return true
      const clean = origin === 'null' ? null : parse(origin)
      if (!clean || clean !== origin) return false
      if (exact.has(clean)) return true
      // With no PUBLIC_ORIGIN, "the page this server itself served" is judged by Host.
      if (!own && host && new URL(clean).host === host.toLowerCase()) return true
      return suffixes.some(s => clean.startsWith(s.scheme) && clean.endsWith(s.tail))
    },
    /** For the CSP on HTML: who may put the page in a frame. */
    get frameAncestors() {
      return any ? '*' : ["'self'", ...exact, ...suffixes.map(s => s.source)].join(' ')
    },
  }
}
