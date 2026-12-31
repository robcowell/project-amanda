// Amanda on any website, with one line:
//
//   <script async src="https://your-host/embed.js" data-label="Talk to Amanda"></script>
//
//   data-label   words beside the bubble              (default "Talk to Amanda")
//   data-side    "right" or "left"                    (default right)
//   data-color   the bubble's colour                  (default #1d2a33)
//   data-host    where she is served from             (default: where this script came from)
//
// Nothing secret belongs in these attributes. Nothing loads until the bubble is tapped, and
// she lives in a frame of her own, so the site's page and hers cannot disturb each other.
;(() => {
  const tag = document.currentScript
  if (!tag || window.__amandaEmbed) return
  window.__amandaEmbed = true
  const { label = 'Talk to Amanda', side = 'right', color = '#1d2a33', host } = tag.dataset
  const home = new URL(host ? `${host.replace(/\/$/, '')}/` : './', host ? location.href : tag.src)
  const paint = CSS.supports('color', color) ? color : '#1d2a33'

  const mount = () => {
    const root = document.createElement('div')
    const shadow = root.attachShadow({ mode: 'open' })
    const at = side === 'left' ? 'left' : 'right'
    shadow.innerHTML = `<style>
      :host{all:initial}
      *{box-sizing:border-box}
      button{font:500 16px/1.2 system-ui,sans-serif;border:0;cursor:pointer;touch-action:manipulation}
      button:focus-visible{outline:3px solid #1c6fb8;outline-offset:3px}
      .bubble{position:fixed;z-index:2147483000;bottom:max(20px,env(safe-area-inset-bottom));${at}:max(20px,env(safe-area-inset-${at}));display:flex;align-items:center;gap:10px;min-height:56px;padding:0 22px 0 18px;border-radius:99px;color:#fff;box-shadow:0 8px 28px #1d2a3340}
      svg{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
      .panel{position:fixed;z-index:2147483001;bottom:max(20px,env(safe-area-inset-bottom));${at}:max(20px,env(safe-area-inset-${at}));width:min(400px,calc(100vw - 40px));height:min(680px,calc(100dvh - 40px));border-radius:24px;overflow:hidden;background:#e3ecf2;box-shadow:0 18px 60px #1d2a3350}
      iframe{border:0;width:100%;height:100%;display:block}
      .close{position:absolute;top:8px;right:8px;width:44px;height:44px;border-radius:50%;display:grid;place-items:center;background:#ffffffc4;color:#1d2a33}
      [hidden]{display:none!important}
      @media(max-width:520px){.panel{inset:0;width:100%;height:100dvh;border-radius:0}.close{top:max(8px,env(safe-area-inset-top))}}
    </style>
    <button class="bubble" type="button" aria-haspopup="dialog"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5c0 3.900-3.600 7-8 7-1 0-2-.200-2.900-.500L5 19.500l1-3.200c-1.200-1.300-2-3-2-4.800 0-3.900 3.600-7 8-7s8 3.100 8 7z"/></svg><span></span></button>
    <div class="panel" role="dialog" hidden><button class="close" type="button" aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`
    const bubble = shadow.querySelector('.bubble'), panel = shadow.querySelector('.panel'), close = shadow.querySelector('.close')
    bubble.style.background = paint
    bubble.querySelector('span').textContent = label
    panel.setAttribute('aria-label', label)
    let frame = null
    const tell = (m) => frame?.contentWindow?.postMessage(m, home.origin)
    const open = () => {
      if (!frame) {
        frame = document.createElement('iframe')
        frame.title = label
        frame.allow = 'autoplay; screen-wake-lock; clipboard-write'
        frame.src = new URL('index.html?embed', home).href
        panel.prepend(frame)
      }
      panel.hidden = false; bubble.hidden = true
      tell('amanda:show')
      close.focus()
    }
    // Kept, not removed: the conversation is still there when the bubble is tapped again.
    const shut = () => { tell('amanda:hide'); panel.hidden = true; bubble.hidden = false; bubble.focus() }
    bubble.onclick = open
    close.onclick = shut
    shadow.addEventListener('keydown', (e) => { if (e.key === 'Escape') shut() })
    addEventListener('message', (e) => { if (frame && e.source === frame.contentWindow && e.origin === home.origin && e.data === 'amanda:close') shut() })
    document.body.append(root)
  }
  document.body ? mount() : addEventListener('DOMContentLoaded', mount)
})()
