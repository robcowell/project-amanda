// "Which voice?": a few recordings to choose between. Nothing is fetched until it is opened.
//
// assets/voice/compare/index.json: a list, or { voices: [...] }, of { name, file, note?, id? }.

const KEY = 'amanda.voice'
const recall = () => { try { return JSON.parse(localStorage.getItem(KEY)) } catch { return null } }
const PLAY = 'M8 5.5v13l10.5-6.5z', STOP = 'M7 7h10v10H7z'

export function createVoiceChoice({ $, base, beforePlay }) {
  let picked = recall(), opened = false, playing = null

  function quiet() {
    if (!playing) return
    playing.audio.pause()
    playing.audio.currentTime = 0
    playing.show(false)
    playing = null
  }

  function row(v) {
    const name = String(v.name ?? v.label ?? v.id)
    const line = document.createElement('div'), button = document.createElement('button')
    line.className = 'voice'
    button.type = 'button'
    button.disabled = true
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path/></svg><span></span>'
    button.lastChild.textContent = name
    const audio = new Audio()
    const me = { audio, show(on) { button.setAttribute('aria-pressed', on); button.setAttribute('aria-label', `${on ? 'Stop' : 'Play'} ${name}`); button.querySelector('path').setAttribute('d', on ? STOP : PLAY) } }
    me.show(false)
    audio.onended = () => { if (playing === me) quiet() }
    button.onclick = () => {
      const again = playing === me
      quiet()
      if (again) return
      beforePlay()
      playing = me
      me.show(true)
      audio.play().catch(() => { if (playing === me) quiet() })
    }
    // Through fetch, so it is ready to sound inside the tap and works where media hosts are limited.
    fetch(new URL(v.file, base)).then((r) => { if (!r.ok) throw r; return r.blob() })
      .then((b) => { audio.src = URL.createObjectURL(b); button.disabled = false })
      .catch(() => { button.lastChild.textContent = `${name} (did not load)` })

    const label = document.createElement('label'), radio = document.createElement('input')
    Object.assign(radio, { type: 'radio', name: 'voice', value: v.id ?? name, id: `voice-${v.id ?? name}`, checked: picked?.id === (v.id ?? name) })
    radio.onchange = () => { picked = { id: v.id ?? name, name }; try { localStorage.setItem(KEY, JSON.stringify(picked)) } catch { /* this visit only */ } }
    label.append(radio, 'Choose')
    radio.setAttribute('aria-label', `Choose ${name}`)
    line.append(button, label)
    if (v.note) {
      const note = document.createElement('p')
      note.textContent = v.note
      note.id = `note-${v.id ?? name}`.replace(/\W+/g, '-')
      radio.setAttribute('aria-describedby', note.id)
      line.append(note)
    }
    return line
  }

  async function open() {
    if (opened) return
    opened = true
    try {
      const r = await fetch(new URL('index.json', base))
      if (!r.ok) throw r
      const got = await r.json(), list = Array.isArray(got) ? got : got.voices ?? got.lines ?? got.items
      $('voicelist').append(...list.map(row))
    } catch {
      opened = false
      $('voicenote').textContent = 'The recordings did not load. Close this and open it again to retry.'
    }
  }

  $('voices').hidden = false
  $('voices').addEventListener('toggle', () => ($('voices').open ? open() : quiet()))
  $('readings').addEventListener('close', quiet)
  return { get picked() { return picked } }
}
