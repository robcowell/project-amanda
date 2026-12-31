// Protocol v1, receiving side. The spec is avatar-orchestrator/PROTOCOL.md.
//
// Python is the producer and rejects bad values, because failing loudly is how a
// director bug gets fixed. This is a consumer, so it follows the Unreal decoder:
// clamp coefficients, floor durations at zero, fall back on unknown vocabulary, and
// refuse only what cannot be read at all. A refused message costs one direction, not
// the conversation: nothing here throws.

export const PROTOCOL_VERSION = 1;

export const PRESETS = [
  'neutral_attentive', 'listening', 'considering', 'mildly_amused', 'warm', 'concerned',
  'uncertain', 'confused', 'surprised', 'explaining', 'enthusiastic', 'serious',
];

export const GAZE_TARGETS = [
  'user', 'slightly_left', 'slightly_right', 'down', 'distant', 'object_of_interest',
];

export const CANCEL_REASONS = ['barge_in', 'error', 'shutdown', 'superseded'];

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);

class Refused extends Error {}

/** Reads one payload, noting everything it had to correct. */
class Reader {
  constructor(payload) { this.payload = payload; this.warnings = []; }

  string(key, fallback) {
    const v = this.payload[key];
    if (typeof v === 'string') return v;
    if (fallback === undefined) throw new Refused(`missing required field '${key}'`);
    if (v != null) this.warnings.push(`'${key}' was not a string; ignored`);
    return fallback;
  }

  unit(key, fallback) {
    const v = this.payload[key];
    if (!isNumber(v)) {
      if (fallback === undefined) throw new Refused(`missing required field '${key}'`);
      if (v != null) this.warnings.push(`'${key}' was not a number; ignored`);
      return fallback;
    }
    if (v < 0 || v > 1) this.warnings.push(`'${key}' was ${v}, outside 0..1; clamped`);
    return Math.min(1, Math.max(0, v));
  }

  ms(key, fallback) {
    const v = this.payload[key];
    if (!isNumber(v)) {
      if (v != null) this.warnings.push(`'${key}' was not a number; ignored`);
      return fallback;
    }
    if (v < 0) this.warnings.push(`'${key}' was ${v}, negative; floored`);
    return Math.max(0, Math.trunc(v));
  }

  bool(key) {
    const v = this.payload[key];
    if (typeof v !== 'boolean') throw new Refused(`missing required field '${key}'`);
    return v;
  }

  oneOf(key, allowed, unknown, absent) {
    const v = this.string(key, absent);
    if (v === null || allowed.includes(v)) return v;
    this.warnings.push(`unknown ${key} '${v}'; using '${unknown}'`);
    return unknown;
  }
}

const nothing = () => ({});
const utterance = (r) => ({ utterance_id: r.string('utterance_id') });

const PARSERS = {
  'session.started': (r) => ({ session_id: r.string('session_id') }),
  'session.ended': (r) => ({ session_id: r.string('session_id'), reason: r.string('reason', null) }),
  'user.detected': (r) => ({ present: r.bool('present') }),
  'user.speech_started': nothing,
  'user.speech_ended': (r) => ({ duration_ms: r.ms('duration_ms', null) }),
  'assistant.thinking_started': nothing,
  'assistant.thinking_ended': nothing,
  'speech.prepare': (r) => ({
    ...utterance(r),
    preset: r.oneOf('preset', PRESETS, 'neutral_attentive', null),
    text: r.string('text', null),
  }),
  'speech.started': (r) => ({
    ...utterance(r),
    audio_channel: r.string('audio_channel', 'stream'),
    sample_rate: Math.max(1, r.ms('sample_rate', 24000)),
    duration_ms: r.ms('duration_ms', null),
  }),
  'speech.completed': utterance,
  'speech.cancelled': (r) => ({
    ...utterance(r),
    reason: r.oneOf('reason', CANCEL_REASONS, 'barge_in', 'barge_in'),
    fade_ms: r.ms('fade_ms', 80),
  }),
  'performance.update': (r) => ({
    preset: r.oneOf('preset', PRESETS, 'neutral_attentive'),
    intensity: r.unit('intensity'),
    transition_ms: r.ms('transition_ms', 450),
    eye_contact: r.unit('eye_contact', null),
    head_motion: r.unit('head_motion', null),
    brow_activity: r.unit('brow_activity', null),
    smile: r.unit('smile', null),
    gesture_probability: r.unit('gesture_probability', null),
  }),
  'gaze.set_target': (r) => ({
    target: r.oneOf('target', GAZE_TARGETS, 'user'),
    hold_ms: r.ms('hold_ms', 0),
    transition_ms: r.ms('transition_ms', 220),
  }),
  'gesture.trigger': (r) => ({ gesture: r.string('gesture'), intensity: r.unit('intensity', 0.2) }),
  'avatar.reset': nothing,
};

export const EVENTS = Object.keys(PARSERS);
export const isKnownEvent = (event) => Object.hasOwn(PARSERS, event);

/**
 * Check an envelope: a JSON string, or an object already parsed.
 * -> { ok: true, envelope } | { ok: false, error }
 *
 * An event this build does not know still decodes; skipping it is `parse`'s business.
 */
export function decode(raw) {
  let message = raw;
  if (typeof raw === 'string') {
    try { message = JSON.parse(raw); } catch { return { ok: false, error: 'not valid JSON' }; }
  }
  if (!isObject(message)) return { ok: false, error: 'message must be a JSON object' };
  if (message.version !== PROTOCOL_VERSION) {
    return { ok: false, error: `unsupported protocol version ${message.version}, expected ${PROTOCOL_VERSION}` };
  }
  if (typeof message.event !== 'string') return { ok: false, error: "missing required field 'event'" };
  const { version, event, payload = {}, timestamp = 0 } = message;
  if (!isObject(payload)) return { ok: false, error: "'payload' must be an object" };
  if (!isNumber(timestamp)) return { ok: false, error: "'timestamp' must be a number" };
  return { ok: true, envelope: { version, event, timestamp, payload } };
}

/**
 * Read a decoded envelope's payload.
 * -> { ok: true, event, payload, warnings } | { ok: false, error, unknown }
 *
 * Fields it does not recognise are dropped, so new optional ones never break it.
 */
export function parse(envelope) {
  if (!isKnownEvent(envelope.event)) {
    return { ok: false, unknown: true, error: `unknown event '${envelope.event}'` };
  }
  const reader = new Reader(envelope.payload ?? {});
  try {
    const payload = PARSERS[envelope.event](reader);
    return { ok: true, event: envelope.event, payload, warnings: reader.warnings };
  } catch (error) {
    if (error instanceof Refused) return { ok: false, unknown: false, error: error.message };
    throw error;
  }
}
