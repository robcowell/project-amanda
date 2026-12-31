// Protocol v1 envelopes, and the conversation states that emit them.
// A port of amanda.runtime.state_machine: each state owns an animation envelope, so she
// takes part in the conversation before any classifier has said a word about it.

export const PROTOCOL_VERSION = 1

export const envelope = (event, payload = {}, timestamp = Date.now() / 1000) =>
  ({ version: PROTOCOL_VERSION, event, timestamp, payload })

export const MAX_INTENSITY = 0.45

export const ENVELOPES = {
  idle: { preset: 'neutral_attentive', intensity: 0.06, transition_ms: 2000, gaze: 'distant' },
  attentive: { preset: 'neutral_attentive', intensity: 0.12, transition_ms: 700, gaze: 'user' },
  listening: { preset: 'listening', intensity: 0.18, transition_ms: 400, gaze: 'user' },
  // Gaze off-axis and the head still. Not a puzzled face.
  thinking: { preset: 'considering', intensity: 0.28, transition_ms: 520, gaze: 'slightly_right', hold_ms: 900 },
  speaking: { preset: 'warm', intensity: 0.22, transition_ms: 400, gaze: 'user' },
  settling: { preset: 'neutral_attentive', intensity: 0.12, transition_ms: 900 },
}

export function createStates(emit, onChange = () => {}) {
  let state = 'idle'
  return {
    get state() { return state },
    enter(next) {
      if (next === state) return
      const e = ENVELOPES[next]
      if (!e) throw new Error(`unknown state ${next}`)
      const before = state
      state = next
      // Lifecycle events bracket the states they belong to, so the renderer can tell
      // "considering" the mood from thinking the state.
      if (before === 'listening') emit('user.speech_ended', {})
      if (before === 'thinking') emit('assistant.thinking_ended', {})
      if (next === 'listening') emit('user.speech_started', {})
      if (next === 'thinking') emit('assistant.thinking_started', {})
      emit('performance.update', { preset: e.preset, intensity: e.intensity, transition_ms: e.transition_ms })
      if (e.gaze) emit('gaze.set_target', { target: e.gaze, hold_ms: e.hold_ms ?? 0, transition_ms: 220 })
      onChange(next, before)
    },
  }
}
