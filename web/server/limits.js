// Money and rates. The daily cap is hard: the most a call could cost is set aside before the
// call is made, and swapped for the real figure afterwards, so calls in flight can never
// carry the total past the cap between them.
import { createHmac, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { mkdir, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'

const DAY = 86_400_000
const HOUR = 3_600_000
const dayOf = ms => new Date(ms).toISOString().slice(0, 10)

export class Ledger {
  /** `file` keeps the day's total across restarts. What is written includes money set aside,
   *  so a crash forgets nothing it might have been billed for. */
  constructor({ dailyUsd, file = '', now = Date.now, log = () => {} }) {
    Object.assign(this, { cap: dailyUsd, file, now, log, day: dayOf(now()), spent: 0, held: 0, calls: 0 })
    this.durable = Boolean(file)
    if (file) this.#read()
  }

  #read() {
    let raw
    try { raw = readFileSync(this.file, 'utf8') } catch (error) {
      if (error.code === 'ENOENT') return
    }
    try {
      const saved = JSON.parse(raw)
      if (typeof saved.day !== 'string' || !(saved.usd >= 0)) throw new Error('unreadable')
      if (saved.day === this.day) this.spent = saved.usd
    } catch {
      // Not knowing what was spent is treated as having spent it all: closed until midnight.
      this.spent = this.cap
      this.log({ t: 'warning', what: 'STATE_FILE is unreadable; no calls until 00:00 UTC. Delete it to start again from zero.' })
    }
  }

  #roll() {
    const day = dayOf(this.now())
    if (day !== this.day) Object.assign(this, { day, spent: 0, calls: 0 })
  }

  get left() { this.#roll(); return Math.max(0, this.cap - this.spent - this.held) }
  get unspent() { this.#roll(); return Math.max(0, this.cap - this.spent) }
  get secondsToReset() { return Math.ceil((DAY - (this.now() % DAY)) / 1000) }

  /** Sets `usd` aside, or returns null if the day cannot afford it. Call the result once
   *  with what the call really cost. */
  hold(usd) {
    if (usd > this.left) return null
    this.held += usd
    this.save()
    let open = true
    return actual => {
      if (!open) return
      open = false
      this.#roll()
      this.held = Math.max(0, this.held - usd)
      this.spent += actual
      this.calls += 1
      this.save()
    }
  }

  /** `hold`, but if only calls still in flight are in the way, waits a little for them to
   *  settle: they nearly always cost far less than was set aside. */
  async holdSoon(usd, ms, signal) {
    for (const end = this.now() + ms; ;) {
      const settle = this.hold(usd)
      if (settle || usd > this.unspent || this.now() >= end || signal?.aborted) return settle
      await new Promise(resolve => setTimeout(resolve, 100))
    }
  }

  /** One write at a time; whatever changed meanwhile goes in the next. */
  save() {
    if (!this.file) return this.saving
    this.dirty = true
    this.saving ??= (async () => {
      try {
        await mkdir(path.dirname(this.file), { recursive: true })
        while (this.dirty) {
          this.dirty = false
          await writeFile(`${this.file}.tmp`, JSON.stringify({ day: this.day, usd: this.spent + this.held }))
          await rename(`${this.file}.tmp`, this.file)
        }
        this.durable = true
      } catch (error) {
        if (this.durable) this.log({ t: 'warning', what: `cannot write STATE_FILE (${error.code}); the daily cap will not survive a restart` })
        this.durable = false
      } finally { this.saving = undefined }
    })()
    return this.saving
  }
}

/** Per-address counters. Addresses are kept only as a keyed hash that dies with the process. */
export class Visitors {
  constructor({ ipDailyUsd, ipSessions, ipSessionsPerHour, now = Date.now }) {
    Object.assign(this, { ipDailyUsd, ipSessions, ipSessionsPerHour, now, salt: randomBytes(32), seen: new Map() })
  }

  /** An IPv6 customer holds at least a /64, so that is what is counted. */
  key(address) {
    let ip = String(address ?? '').trim().toLowerCase().replace(/^::ffff:(?=\d+\.)/, '').replace(/%.*$/, '')
    if (ip.includes(':')) {
      const [head, tail] = ip.split('::')
      const left = head ? head.split(':') : []
      const right = tail ? tail.split(':') : []
      const full = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right]
      ip = full.slice(0, 4).map(part => part.replace(/^0+(?=.)/, '')).join(':')
    }
    return createHmac('sha256', this.salt).update(ip).digest('base64url').slice(0, 16)
  }

  get(key) {
    let v = this.seen.get(key)
    if (!v) this.seen.set(key, v = { starts: [], usd: 0, day: '', live: 0, sockets: 0 })
    const day = dayOf(this.now())
    if (v.day !== day) Object.assign(v, { day, usd: 0 })
    return v
  }

  /** Counts a new conversation; returns 0, or the seconds to wait. */
  start(key) {
    const v = this.get(key)
    const now = this.now()
    v.starts = v.starts.filter(at => at > now - HOUR)
    if (v.starts.length >= this.ipSessionsPerHour) return Math.ceil((v.starts[0] + HOUR - now) / 1000)
    if (v.live >= this.ipSessions) return 60
    v.starts.push(now)
    return 0
  }

  affords(key, usd) { return this.get(key).usd + usd <= this.ipDailyUsd }
  spend(key, usd) { this.get(key).usd += usd }

  /** Forget anyone with nothing left to limit. */
  prune() {
    const now = this.now()
    const day = dayOf(now)
    for (const [key, v] of this.seen) {
      if (!v.live && !v.sockets && (v.day !== day || !v.usd) && !v.starts.some(at => at > now - HOUR)) this.seen.delete(key)
    }
  }
}

/** The caller's address. A proxy's header is believed only when the config says one is there;
 *  otherwise anybody could name their own. */
export function clientAddress(req, { clientIpHeader, trustedProxies }) {
  if (clientIpHeader) {
    const value = req.headers[clientIpHeader.toLowerCase()]
    if (typeof value === 'string' && value) return value
  }
  if (trustedProxies > 0) {
    const chain = String(req.headers['x-forwarded-for'] ?? '').split(',').map(s => s.trim()).filter(Boolean)
    // Each proxy appends the address it saw, so count from the right: the left is hearsay.
    if (chain.length >= trustedProxies) return chain[chain.length - trustedProxies]
  }
  return req.socket.remoteAddress
}
