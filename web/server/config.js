// Every setting, in one table. All of them come from the environment; the README lists the
// same names, and a test fails if either side drifts. A bad value degrades to the default
// with a warning rather than stopping the service.
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))

export const DEFAULT_GREETING = "Hi, I'm Amanda. What's on your mind?"

// [variable, key, default, lowest allowed number]
export const SETTINGS = [
  ['PORT', 'port', 8080, 0],
  ['HOST', 'host', '0.0.0.0'],
  ['STATIC_DIR', 'staticDir', path.join(here, '..', 'dist')],
  ['PUBLIC_ORIGIN', 'publicOrigin', ''],
  ['ALLOWED_ORIGINS', 'allowedOrigins', ''],
  ['CLIENT_IP_HEADER', 'clientIpHeader', ''],
  ['TRUSTED_PROXIES', 'trustedProxies', 0, 0],
  ['STATE_FILE', 'stateFile', ''],

  ['MODEL', 'model', 'claude-sonnet-5'],
  ['EFFORT', 'effort', 'low'],
  ['MAX_TOKENS', 'maxTokens', 1024, 64],
  ['CLASSIFIER_MODEL', 'classifierModel', 'claude-haiku-5-5'],
  ['GREETING', 'greeting', DEFAULT_GREETING],

  ['DAILY_USD', 'dailyUsd', 5, 0],
  ['IP_DAILY_USD', 'ipDailyUsd', 1, 0],
  ['SESSION_USD', 'sessionUsd', 0.25, 0],
  ['SESSION_TURNS', 'sessionTurns', 80, 1],
  ['SESSION_MINUTES', 'sessionMinutes', 20, 1],
  ['TURNS_PER_MINUTE', 'turnsPerMinute', 20, 1],
  ['TEXT_CHARS', 'textChars', 1000, 1],
  ['IDLE_SECONDS', 'idleS', 180, 1],
  ['MAX_SESSIONS', 'maxSessions', 200, 1],
  ['IP_SESSIONS', 'ipSessions', 8, 1],
  ['IP_SESSIONS_PER_HOUR', 'ipSessionsPerHour', 30, 1],

  ['LOG_TRANSCRIPTS', 'logTranscripts', false],
]

// Read here and passed straight to what needs them. Never part of `config`, so nothing that
// prints the configuration can print them.
export const SECRETS = ['ANTHROPIC_API_KEY', 'TOKEN_SECRET', 'ADMIN_TOKEN']

// Not worth a variable each; tests shorten them.
export const FIXED = {
  tokenS: 120, // a start token's life
  helloMs: 5000, // from open to a valid first frame
  resumeS: 120, // how long a dropped conversation is kept
  firstEventMs: 10_000, // Claude's first event, retries included
  stallMs: 10_000, // between events after that
  turnMs: 60_000, // a whole reply
  moodMs: 4000, // a classification later than this has missed its moment
  pingMs: 20_000,
  sweepMs: 1000,
  frameBytes: 8192,
  bufferBytes: 256 * 1024, // unsent bytes before a client is dropped
  badMessages: 10,
  framesPer10s: 100, // an app sends one or two a second at most
}

export function loadConfig(env = process.env, warn = console.warn) {
  const config = { ...FIXED }
  for (const [name, key, fallback, min] of SETTINGS) {
    const raw = env[name]
    config[key] = fallback
    if (raw === undefined || raw === '') continue
    if (typeof fallback === 'boolean') {
      config[key] = /^(1|true|yes|on)$/i.test(raw)
    } else if (typeof fallback === 'number') {
      const n = Number(raw)
      if (Number.isFinite(n) && n >= min) config[key] = n
      else warn(`${name}=${raw} is not a number of at least ${min}; using ${fallback}`)
    } else {
      config[key] = raw
    }
  }
  return config
}
