// Dollars per million tokens: [input, output, cache write (5 min), cache read].
// From platform.claude.com/docs/en/about-claude/pricing, read 2026-12-31.
// `cacheFrom` is the shortest prompt, in tokens, that the model will cache at all.
const PRICES = {
  'claude-sonnet-5': { usd: [2, 10, 2.5, 0.2], cacheFrom: 1024 },
  'claude-sonnet-5-5': { usd: [2, 10, 2.5, 0.1], cacheFrom: 512 },
  'claude-sonnet-5-6': { usd: [2, 10, 2.5, 0.1], cacheFrom: 512 },
  'claude-sonnet-4-6': { usd: [3, 15, 3.75, 0.3], cacheFrom: 1024 },
  'claude-opus-5': { usd: [5, 25, 6.25, 0.5], cacheFrom: 512 },
  'claude-opus-5-5': { usd: [4, 20, 5, 0.2], cacheFrom: 512 },
  'claude-opus-5-6': { usd: [4, 20, 5, 0.2], cacheFrom: 512 },
  'claude-opus-4-8': { usd: [5, 25, 6.25, 0.5], cacheFrom: 1024 },
  'claude-haiku-5-5': { usd: [0.1, 0.5, 0.125, 0.01], cacheFrom: 512 },
  'claude-haiku-4-5': { usd: [1, 5, 1.25, 0.1], cacheFrom: 4096 },
}

// A model this table has not heard of is charged as the dearest one, so the daily cap still
// holds: it trips early instead of never.
const UNKNOWN = { usd: [10, 50, 12.5, 1], cacheFrom: 4096 }

export const priceOf = model => PRICES[model] ?? UNKNOWN
export const isPriced = model => model in PRICES

const cost = (model, u) => {
  const [input, output, write, read] = priceOf(model).usd
  return ((u.input_tokens ?? 0) * input + (u.output_tokens ?? 0) * output +
    (u.cache_creation_input_tokens ?? 0) * write + (u.cache_read_input_tokens ?? 0) * read) / 1e6
}

/** What a finished response cost. When a refusal fallback ran, `iterations` lists every
 *  attempt with its own model, and the top-level numbers cover only the last. */
export function usageCost(model, usage) {
  const steps = usage.iterations?.filter(i => i && typeof i.input_tokens === 'number') ?? []
  return steps.length ? steps.reduce((sum, i) => sum + cost(i.model ?? model, i), 0) : cost(model, usage)
}

/** The most a request can cost, set aside before it is sent. A token is never less than one
 *  byte of text, so the byte count is a true ceiling; a declined request may run once more
 *  on a fallback model, at up to that model's price. */
export function worstCase(model, bytes, messages, maxTokens) {
  const [, output, write] = priceOf(model).usd
  const once = ((bytes + 50 * messages + 400) * write + maxTokens * output) / 1e6
  return model.startsWith('claude-sonnet-5-') || model.startsWith('claude-opus-5') ? once * 2.5 : once
}
