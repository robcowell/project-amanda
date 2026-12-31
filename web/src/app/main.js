// The trial page: loads her, wires voice, face and conversation together, and keeps the
// person's side simple. The parts meet only through the interfaces in DESIGN.md.

import { timeline } from './timeline.js'   // first: it times the rest
import { createFace } from 'part:face'
import { createHair } from 'part:hair'
import { PresenceEngine } from '../presence/index.js'
import { createComposer } from '../perform/index.js'
import { createConversation, envelope } from '../brain/index.js'
import { connectClaudePage, connectDictation } from '../brain/claudePage.js'
import { createServerBrain } from '../brain/server.js'
import { createScriptedBrain, REPLIES } from '../brain/scripted.js'
import { createCaptions } from './captions.js'
import { createLips } from './lips.js'
import { createThinning } from './thin.js'
import { createMeter } from './meter.js'
import { createVoiceChoice } from './voices.js'
import { createReadings, deviceFacts, bytesLoaded } from './readings.js'

// Her voice, and the dictionary it reads from, arrive and start beside everything else: seeing
// her does not wait for them.
const voiceCode = import('part:voice')
voiceCode.then(() => timeline.note('voice code ready'), () => {})

const $ = (id) => document.getElementById(id)
const body = document.body
const canvas = $('amanda'), box = $('say'), send = $('send'), mic = $('mic')
const asked = new URLSearchParams(location.search)
const embedded = asked.has('embed')
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
const roomy = matchMedia('(hover: hover) and (pointer: fine)').matches   // focusing the box will not raise a keyboard
if (embedded) body.dataset.embed = ''
if (asked.has('still')) body.dataset.still = ''   // tools/still.mjs photographs her opening pose

const notice = (text = '') => { $('notice').textContent = text }
const seconds = () => performance.now() / 1000

// ---- room for her, with or without a keyboard ------------------------------------------------ //

const vv = window.visualViewport
let face = null, fitted = ''
function fit() {
  // iOS slides the page under the keyboard rather than shortening it, so follow what is visible.
  const h = Math.round(vv?.height ?? innerHeight), top = Math.round(vv?.offsetTop ?? 0)
  const zoomed = (vv?.scale ?? 1) > 1.01
  if (!zoomed) {
    document.documentElement.style.setProperty('--vh', `${h}px`)
    document.documentElement.style.setProperty('--vt', `${top}px`)
  }
  body.toggleAttribute('data-keys', document.activeElement === box && !roomy)
  const now = `${canvas.clientWidth}x${canvas.clientHeight}`
  if (face && now !== fitted) { fitted = now; face.resize() }
}
vv?.addEventListener('resize', fit); vv?.addEventListener('scroll', fit)
addEventListener('resize', fit)
box.addEventListener('focus', fit); box.addEventListener('blur', () => setTimeout(fit, 50))
fit()

// ---- loading ----------------------------------------------------------------------------------- //

const share = { face: 0, voice: 0, hair: 0 }
function progress(part) {
  return (a, b) => {
    // Accepts a fraction, (loaded, total) or { loaded, total }.
    const v = typeof a === 'object' && a ? a.loaded / a.total : b > 0 ? a / b : a
    if (!Number.isFinite(v)) return
    share[part] = Math.max(share[part], Math.min(1, v))
    const done = share.face * 0.65 + share.hair * 0.2 + share.voice * 0.15
    $('hello').style.setProperty('--done', done.toFixed(3))
    $('bar').setAttribute('aria-valuenow', Math.round(done * 100))
  }
}

const meter = createMeter()
const captions = createCaptions($('caption'), { reduced })

function log(who, text) {
  const p = document.createElement('p')
  p.textContent = `${who}: ${text}`
  $('log').append(p)
  while ($('log').children.length > 60) $('log').firstChild.remove()
}

// This tab only, and never the server's conversation: a reload should not lose your place.
const store = {
  get() { try { return JSON.parse(sessionStorage.getItem('amanda')) ?? {} } catch { return {} } },
  set(v) { try { sessionStorage.setItem('amanda', JSON.stringify(v)) } catch { /* private window */ } },
}

async function boot(keptNow) {
  timeline.note('code ready')
  const settings = fetch('trial.json').then((r) => r.json()).catch(() => ({}))
  const presence = new PresenceEngine({ seed: Date.now() % 1e6 })
  const emit = (event, payload) => presence.handle(envelope(event, payload), seconds())
  const assetBase = new URL('assets/', document.baseURI).href

  // Everything starts at once, and each part is used as soon as it is there.
  const facing = createFace(canvas, { assetBase, look: 'real', maxPixelRatio: 2, onProgress: progress('face') })
  // She can be met without her hair; she cannot be met without her face.
  const hairing = createHair({ assetBase }).then((h) => { progress('hair')(1); return h }).catch((e) => { console.warn('hair', e); return null })
  facing.catch(() => {})   // reported below, where it is waited for
  const voice = await (await voiceCode).createVoice({ prefer: ['device', 'claude', 'browser', 'silent'], assetBase, onProgress: progress('voice') })
  const trial = await settings
  let hair = null, thinning = null

  // ---- who answers ----------------------------------------------------------------------------- //

  // The greeting needs nobody, so nothing waits for this: claude.use() can take a minute to say
  // "not here". A question waits a while with a thinking face, and is then handed back. Practice
  // lines stand in only once it is certain there is no Claude, and the label says so.
  let brain = null
  const finding = findBrain(trial).then((b) => { brain = b ?? createScriptedBrain(); showWho(); return brain })
  const chosen = () => brain ?? Promise.race([finding, new Promise((_, no) => setTimeout(() => no({ code: 'connecting' }), trial.connectMs ?? 15000))])
  const think = async (args) => {
    think.current = null
    const b = await chosen()
    think.current = b
    think.mayAsk = b.think.mayAsk
    try { return await b.think(args) } finally { think.mayAsk = b.think.mayAsk }
  }
  think.mayAsk = true
  think.interrupted = (e) => think.current?.think.interrupted?.(e)
  const classify = async (args) => (await chosen()).classify(args)
  function showWho() {
    body.toggleAttribute('data-practice', brain.kind === 'scripted')
    $('who').textContent = brain.kind === 'scripted' ? 'Practice lines, not Claude' : 'Not a real person'
  }

  // Before the conversation listens, so a caption can use the timings of its own phrase.
  const tracks = new Map()
  voice.on('start', ({ id, track }) => {
    tracks.set(id, track)
    if (tracks.size > 12) tracks.delete(tracks.keys().next().value)
  })

  const talk = createConversation({ think, voice, emit, classify })
  let saved = { history: [], draft: '' }
  const keep = () => { saved = { history: brain?.kind === 'server' ? [] : talk.history, draft: box.value }; store.set(saved) }
  const kept = keptNow()
  if (kept.history?.length) talk.restore(kept.history)
  if (kept.draft) box.value = kept.draft
  window.claude?.hot?.snapshot?.(() => saved)

  const deviceVoice = () => voice.status?.voices?.find((v) => v.kind === 'device')
  const onDevice = () => {
    const v = deviceVoice()
    if (!v) return []
    return [['Voice on this phone', v.state === 'dead' ? `not used: ${v.why ?? 'unknown'}` : v.rtf ? `${v.rtf.toFixed(2)} s of work per second of speech` : v.state === 'loading' ? 'downloading' : 'not loaded yet']]
  }

  const readings = createReadings({
    $, meter, timeline,
    // The voice is fetched in a worker, whose downloads the page's own timeline does not list.
    extraBytes: () => deviceVoice()?.loaded ?? 0,
    runMs: trial.runMs, stepMs: trial.stepMs,
    choice: () => choice?.picked?.name,
    pace: () => $('pace').querySelector(':checked').parentElement.textContent.trim(),
    facts: () => [
      ['Voice', `${voice.kind}${voice.exact ? ', exact lips' : ', lips estimated'}`],
      ...onDevice(),
      ['Answers from', brain ? [brain.label, brain.info.applied ?? (brain.info.tier && `${brain.info.tier} tier, not ${brain.info.model}`)].filter(Boolean).join(', ') : 'still looking'],
      ['Hair', hair ? `${Math.round(thinning.quality * 100)}% of the fine strands` : 'did not load'],
      ['Picture scale, triangles', `${face?.stats?.scale ?? '?'}, ${face?.stats?.triangles ?? '?'}`],
      ...(device ??= deviceFacts(canvas)),
      ...(STUBS.length ? [['Placeholder parts', STUBS.join(', ')]] : []),
    ],
    sayLine: practise,
  })
  function practise() { if (body.dataset.stage === 'talking' && !talk.busy && !document.hidden) talk.greet({ text: REPLIES[line++ % REPLIES.length], keep: false }) }
  let device = null   // asked for when it is shown: before she is drawn it would take her canvas
  const choice = trial.compare && createVoiceChoice({ $, base: new URL('voice/compare/', assetBase), beforePlay: () => talk.interrupt() })
  let line = 0
  // How fast she talks: heard at once, and remembered on this phone.
  const paces = [...$('pace').querySelectorAll('input')]
  try { const was = paces.find((r) => r.value === localStorage.getItem('amanda.pace.rosie')); if (was) { was.checked = true; voice.pace = +was.value } } catch { /* normal */ }
  $('pace').onchange = async (e) => {
    voice.pace = +e.target.value
    try { localStorage.setItem('amanda.pace.rosie', e.target.value) } catch { /* this visit only */ }
    await talk.interrupt()
    practise()
  }
  readings.needs(trial.needs, trial.about)

  // ---- every frame -------------------------------------------------------------------------------- //

  let running = 0, typing = false, composer = null
  const lips = createLips()
  // Cut off, she has no end of phrase to settle from: the shape she was in is let go instead.
  voice.on('end', ({ id, complete }) => lips.ended(complete === false ? null : tracks.get(id)))
  function frame(ms) {
    running = requestAnimationFrame(frame)
    const now = ms / 1000
    const at = voice.position()
    const track = at && tracks.get(at.id)
    const seen = at && at.ms + Math.min(50, Math.max(16, 1500 / (meter.current ?? 60)))   // this picture reaches the eye about a frame and a half from now
    face.render({ now, ...composer.composeFrame(presence.tick(now), lips.at(track, seen, now), {
      typing,
      accent: track?.accent?.(at.ms),     // nods and brows on the words she leans on
      closure: track?.closure?.(seen),   // expressions give way while the lips meet
    }) })
    captions.update(at)
    meter.frame(ms)
  }
  const play = () => { if (!running && composer) running = requestAnimationFrame(frame) }
  const pause = () => { cancelAnimationFrame(running); running = 0; meter.pause(); talk.interrupt() }
  document.addEventListener('visibilitychange', () => (document.hidden ? pause() : play()))
  addEventListener('pagehide', () => brain?.end?.())
  addEventListener('message', (e) => {
    if (e.source !== parent || parent === window) return
    if (e.data === 'amanda:hide') pause()
    if (e.data === 'amanda:show') play()
  })

  // ---- the tap ---------------------------------------------------------------------------------------- //

  // The button works from the moment the greeting can be played. Tapped before she has been drawn,
  // the tap still counts (it is what lets a phone make sound) and she speaks as soon as she is there.
  let tapped = null, live = false
  const hello = $('hello')
  hello.disabled = false
  hello.textContent = talk.history.length ? 'Carry on' : 'Say hello'
  timeline.note('greeting ready to play, button works')
  hello.onclick = () => {
    if (tapped != null) return
    tapped = performance.now()
    voice.unlock?.()
    if (live) return start()
    hello.setAttribute('aria-busy', 'true')
    hello.textContent = 'One moment'
  }
  function start() {
    body.dataset.stage = 'talking'
    if (talk.history.length) {
      // Back after a reload: she does not introduce herself twice.
      captions.show({ id: '', text: talk.history.findLast((m) => m.role === 'assistant')?.content ?? '' })
      captions.finish()
      finding.then((b) => b.connect?.()).catch(() => {})
      if (roomy) box.focus({ preventScroll: true })
      grow(); buttons()
      return
    }
    // One she already has the sound of, so nothing is waited for. Our server tells Claude which
    // words she opened with, so there it is always the same line (its GREETING setting).
    const greeting = (trial.brain !== 'server' && voice.greetings?.[0]?.text) || trial.greeting || "Hi, I'm Amanda. What's on your mind?"
    talk.greet({ text: greeting })
    const off = talk.on('timing', () => {
      off()
      readings.data.firstWord = performance.now() - tapped
      readings.data.bytesAtFirstWord = [bytesLoaded(), deviceVoice()?.loaded ?? 0]
    })
    finding.then(async (b) => { await b.connect?.(); if (b.info.limits?.textChars) box.maxLength = b.info.limits.textChars }).catch(() => {})   // our server's token is short-lived: fetch it now
    if (roomy) box.focus({ preventScroll: true })
    if (voice.kind === 'silent') notice(SILENT)
    grow(); buttons()
  }

  // ---- talking ------------------------------------------------------------------------------------------- //

  const speaking = () => talk.busy && talk.state !== 'thinking'
  function buttons() {
    const stop = talk.busy && !box.value.trim() && !listening
    send.toggleAttribute('data-stop', stop)
    send.setAttribute('aria-label', stop ? 'Stop Amanda' : 'Send')
    $('touch').hidden = !speaking()
  }

  talk.on('state', ({ state, before }) => {
    if (state === 'settling') captions.finish()
    if (before === 'thinking') captions.waited()
    buttons()
  })
  talk.on('phrase', (p) => { notice(voice.kind === 'silent' ? SILENT : ''); captions.show({ ...p, track: tracks.get(p.id) }); buttons() })
  talk.on('user', ({ text }) => { captions.you(text, true); log('You', text); buttons(); slow() })
  talk.on('said', ({ text, interrupted }) => { if (interrupted) captions.cut(text); log('Amanda', interrupted ? `${text} (interrupted)` : text); keep(); buttons() })
  talk.on('withdrawn', () => captions.clear())
  talk.on('timing', ({ kind, asked, firstText, firstSound }) => {
    if (kind === 'reply') readings.data.replies.push({ firstText: firstText - asked, firstSound: firstSound - asked })
  })
  talk.on('error', ({ code, reason, userText, nothingSaid }) => {
    captions.clear()
    notice(MESSAGES[reason] ?? MESSAGES[code] ?? MESSAGES.upstream_error)
    if (nothingSaid && code !== 'refused' && !box.value.trim()) { box.value = userText; grow() }
    keep(); buttons()
  })

  voice.on('kind', ({ kind }) => { if (kind === 'silent' && body.dataset.stage === 'talking') notice(SILENT) })
  // The platform's own Stop button is the person cutting her off, like any other.
  voice.on('error', ({ code, reason }) => { if (code === 'viewer_stopped' || reason === 'viewer_stopped') talk.interrupt() })

  let slowTimer = 0
  function slow() {
    clearTimeout(slowTimer)
    slowTimer = setTimeout(() => { if (talk.state === 'thinking') notice(think.mayAsk ? 'If Claude asks for permission, allow it so she can answer.' : 'Still thinking. Some answers take a little while.') }, think.mayAsk ? 4000 : 9000)
  }

  async function submit() {
    if (listening) { await dictation.stop().catch(() => {}); listening = false }
    const text = box.value.trim().slice(0, box.maxLength)   // dictation is not held to maxlength
    if (!text) { if (talk.busy) talk.interrupt(); return }
    box.value = ''
    if (!roomy) box.blur()   // the keyboard goes, and she has the whole screen to answer in
    clearTimeout(quiet); typed(false)
    grow(); keep(); notice()
    talk.userSaid(text).then(keep, keep)
  }
  $('talk').onsubmit = (e) => { e.preventDefault(); submit() }
  box.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit() } }
  let quiet = 0
  box.oninput = () => {
    grow(); keep(); buttons()
    clearTimeout(quiet)
    typed(!!box.value)
    quiet = setTimeout(() => typed(false), 6000)
  }
  function typed(on) { typing = on; talk.userTyping(on) }
  function grow() {
    if (!box.offsetParent) return
    box.style.height = 'auto'
    box.style.height = `${box.scrollHeight}px`
  }
  $('touch').onclick = () => talk.interrupt()
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('readings').open) { if (talk.busy) talk.interrupt(); else if (embedded) parent.postMessage('amanda:close', '*') } })

  // ---- the microphone button, where there is dictation ---------------------------------------------------- //

  let dictation = null, listening = false, before = ''
  connectDictation({
    onText({ text, final }) {
      box.value = `${before}${text}`.trimStart()
      if (final) before = box.value
      grow(); buttons()
    },
    onState({ state, reason }) {
      const was = listening
      listening = state === 'listening' || state === 'starting'
      mic.setAttribute('aria-pressed', listening)
      mic.setAttribute('aria-label', listening ? 'Stop and send' : 'Speak instead of typing')
      box.placeholder = listening ? 'Listening' : 'Say something'
      if (state === 'listening') typed(true)
      if (state === 'idle') {
        typed(false)
        if (reason === 'unavailable' || reason === 'not_granted') mic.hidden = true
        if (was && (reason === 'viewer_stopped')) submit()
      }
      buttons()
    },
  }).then((d) => { dictation = d; mic.hidden = !d }).catch(() => {})
  mic.onclick = () => {
    if (listening) return submit()
    before = box.value ? `${box.value.trim()} ` : ''
    dictation.start().catch(({ code }) => {   // first, and in the click, or it is refused
      if (code === 'not_granted' || code === 'unavailable') { mic.hidden = true; notice('Dictation is off here. You can type instead.') }
      else if (code !== 'stopped' && code !== 'dismissed') notice('I could not start listening. Try again, or type.')
    })
    talk.interrupt()
  }

  grow(); buttons()

  // ---- she appears ----------------------------------------------------------------------------------- //

  ;[face, hair] = await Promise.all([facing, hairing])
  timeline.note('every part ready')
  composer = createComposer({ viewer: face.viewer })
  if (hair) {
    face.mountHair?.(hair)
    if (hair.meanColour) face.setHairColour?.(hair.meanColour)   // brows and lashes follow it
  }
  thinning = createThinning({ hair, scale: () => face.stats?.held ? .5 : face.stats?.scale ?? 1, active: () => body.dataset.stage === 'talking' })
  meter.onSecond(thinning.second)
  fitted = ''
  fit()
  composer.lookAway()
  for (const part in share) progress(part)(1)
  requestAnimationFrame((ms) => {
    frame(ms)
    requestAnimationFrame(() => {
      readings.data.onScreen = performance.now()
      timeline.note('first live picture of her'); timeline.finish()
      live = true
      body.dataset.stage = 'ready'
      if (!navigator.connection?.saveData) voice.preload?.()   // so her first real answer is in her own voice
      if (asked.has('still')) return
      // The live picture has quite covered the still one before she moves.
      setTimeout(() => {
        $('still')?.closest('picture').remove()
        talk.begin(); composer.lookUp(seconds())
        if (tapped != null) start()
      }, reduced ? 0 : 350)
    })
  })
  if (asked.has('test')) window.amandaTest = { timeline, face, hair, tracks, talk, voice, meter, readings, presence, get brain() { return brain } }
}

const SILENT = 'Her voice is not available here, so read along.'

const MESSAGES = {
  usage_limit: 'You have reached your Claude usage limit for now. Your words are still here for later.',
  rate_limited: 'Too many questions at once. Give it a minute, then send again.',
  refused: '',
  not_granted: 'She needs your permission to use Claude before she can answer. You can allow it in this page’s Permissions menu.',
  sampling_disabled: 'Claude is not available on this account, so she cannot answer here.',
  session_expired: 'Please sign in to Claude again, then send it once more.',
  empty_completion: 'No answer came back. Try saying it another way.',
  connecting: 'Still connecting to Claude. Your words are still here, so send them again in a moment.',
  too_long: 'That was too long for her to take in. Try a shorter version.',
  busy: 'Everyone is talking to her at once. Try again in a minute.',
  resting: 'She has used up today’s conversations. She is back at midnight UTC.',
  unavailable: 'She cannot be reached at the moment. Try again shortly.',
  upstream_error: 'The connection dropped. Your words are still here, so send them again.',
}

async function findBrain(trial) {
  if (trial.brain === 'scripted') return null
  if (trial.brain === 'server') return createServerBrain({ url: new URL(trial.server ?? '/', location.href).href })
  return connectClaudePage(trial.model ? { model: trial.model } : {}).catch(() => null)
}

// A new version of the page hands over what the old one held. Loading does not wait for it.
let handed = null
window.claude?.hot?.ready?.((data) => { handed = data })
boot(() => (handed?.history ? handed : store.get())).catch((e) => {
  console.error(e)
  $('bar').hidden = $('hello').hidden = true
  $('notice').textContent = /webgl/i.test(String(e)) ? 'This browser cannot draw her. Try a recent Safari or Chrome.' : 'She could not be loaded. Check your connection and reload the page.'
})
