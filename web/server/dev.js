// `npm run dev`: the whole server on this machine, against the stand-in for Claude. No key,
// no cost, any origin. Say "[refusal]", "[slow]", "[overload]" or "[disconnect]" to see those.
import { createFakeAnthropic } from './dev/fake-anthropic.js'
import { loadConfig } from './config.js'
import { createAmanda } from './index.js'

const fake = createFakeAnthropic({ firstMs: 650, tokenMs: 40, moodMs: 900, slowMs: 6000 })
const claudeURL = await fake.listen()
const config = loadConfig({ HOST: '127.0.0.1', ALLOWED_ORIGINS: '*', ...process.env })
const amanda = createAmanda({ config, claudeURL, secrets: { ANTHROPIC_API_KEY: 'not-a-key' } })
console.log(`Scripted Amanda on http://localhost:${await amanda.listen()}`)
