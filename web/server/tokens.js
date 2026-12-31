// Signed, short-lived tokens: base64url(JSON) + "." + HMAC-SHA256. Nothing in one is secret;
// the signature only stops anyone but this server making one.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

export const newId = prefix => `${prefix}_${randomBytes(12).toString('base64url')}`

export function tokenSigner(secret, now = Date.now) {
  // Hashed so that a secret of any length gives a full-size key.
  const key = secret ? createHash('sha256').update(secret).digest() : randomBytes(32)
  const mac = body => createHmac('sha256', key).update(body).digest()

  return {
    sign(kind, claims, seconds) {
      const body = Buffer.from(JSON.stringify({ ...claims, k: kind, x: Math.floor(now() / 1000) + seconds })).toString('base64url')
      return `${body}.${mac(body).toString('base64url')}`
    },
    /** The claims, or null for anything forged, expired, malformed or of another kind. */
    verify(kind, token) {
      if (typeof token !== 'string' || token.length > 1024) return null
      const [body, signature, ...rest] = token.split('.')
      if (!body || !signature || rest.length) return null
      const given = Buffer.from(signature, 'base64url')
      const wanted = mac(body)
      if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return null
      try {
        const claims = JSON.parse(Buffer.from(body, 'base64url').toString())
        return claims.k === kind && claims.x > now() / 1000 ? claims : null
      } catch { return null }
    },
  }
}
