// Claude through the page capabilities of a claude.ai artifact, on the viewer's own account.
// Nothing here blocks: claude.use() can take a minute to say "not here", so callers get
// promises and the page carries on without them.

import { CONVERSATION_SYSTEM, PERFORMANCE_SYSTEM, CLASSIFIER_PRESETS, classifierPrompt } from './prompts.js'

/** The repo's measured choice (config/avatar.yaml). A viewer without it gets `modelTier`. */
export const MODEL = 'claude-sonnet-5'

const SAY = {
  refused: "I'd rather not get into that one. Is there something else you'd like to talk about?",
}
// Asking again in this view cannot work.
const PERMANENT = new Set(['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed'])

export async function connectClaudePage({ claude = globalThis.claude, model = MODEL, effort = 'low' } = {}) {
  if (!claude?.use) return null
  const sample = await claude.use('sample').catch(() => null)
  return sample && createClaudeBrain(sample, { model, effort })
}

export function createClaudeBrain(sample, { model = MODEL, effort = 'low' } = {}) {
  const info = { model, applied: null, tier: null, gone: null }

  async function think({ messages, signal, onText }) {
    if (info.gone) throw { code: info.gone }
    try {
      const r = await sample([{ role: 'user', content: CONVERSATION_SYSTEM }, ...messages], {
        cache: false, signal, model, effort, modelTier: 'default',
        onText: ({ text, delta }) => { think.mayAsk = false; onText({ text, delta }) },
      })
      think.mayAsk = false
      // A named model this viewer cannot have is replaced without an error; this is the only sign.
      info.applied = r.modelApplied ?? null
      info.tier = r.modelTierApplied ?? null
      return r.text
    } catch (e) {
      const code = e?.code ?? 'upstream_error'
      if (code !== 'cancelled') think.mayAsk = false
      if (PERMANENT.has(code)) info.gone = code
      throw { code, reason: e?.reason, say: SAY[code] }
    }
  }
  think.mayAsk = true   // the first call puts up claude.ai's own question
  think.info = info

  async function classify({ userText, reply, signal }) {
    if (info.gone) return null
    return sample.json(
      `${PERFORMANCE_SYSTEM}\n\nReply with only a JSON object like {"preset":"neutral_attentive","intensity":0.15}. ` +
      `"preset" is one of: ${CLASSIFIER_PRESETS.join(', ')}.\n\n${classifierPrompt(userText, reply)}`,
      { modelTier: 'quick', signal, cache: false },
    )
  }
  return { kind: 'claude', label: 'Claude', think, classify, info }
}

/** Dictation, or null. `start()` must be called straight from a click. */
export async function connectDictation({ claude = globalThis.claude, onText, onState }) {
  const d = await claude?.use?.('dictation')?.catch?.(() => null)
  if (!d) return null
  d.onPartial(({ text }) => onText({ text, final: false }))
  d.onFinal(({ text }) => onText({ text, final: true }))
  d.onState(({ state, reason }) => onState({ state, reason }))
  return { start: () => d.start(), stop: () => d.stop(), active: () => d.active() }
}
