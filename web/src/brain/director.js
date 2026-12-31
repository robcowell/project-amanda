import { CLASSIFIER_PRESETS } from './prompts.js'
import { MAX_INTENSITY } from './protocol.js'

export const MIN_REPLY_CHARS = 120

/** A classifier's answer as a performance.update payload, or null. Intensity is clamped,
 *  not rejected: the value comes from a model, and this ceiling is what holds when the
 *  prompt does not. */
export function direction(answer, { presets = CLASSIFIER_PRESETS, maxIntensity = MAX_INTENSITY, transitionMs = 450 } = {}) {
  if (!answer || !presets.includes(answer.preset)) return null
  const n = typeof answer.intensity === 'number' ? answer.intensity : NaN
  if (!Number.isFinite(n)) return null
  return { preset: answer.preset, intensity: Math.min(maxIntensity, Math.max(0, n)), transition_ms: transitionMs }
}
