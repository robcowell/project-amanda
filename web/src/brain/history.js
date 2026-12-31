import { INTERRUPTION_NOTE } from './prompts.js'

/** What was said, by both, as both heard it. Capped from the front. */
export class History {
  constructor({ maxMessages = 40, maxChars = 24000 } = {}) {
    Object.assign(this, { maxMessages, maxChars, messages: [], interrupted: false })
  }
  user(content) { return this.#add({ role: 'user', content }) }
  /** A reply, as far as it was heard. Nothing heard means nothing was said. */
  assistant(content, { interrupted = false } = {}) {
    if (!content.trim()) return null
    this.interrupted = interrupted
    return this.#add({ role: 'assistant', content: content.trim() })
  }
  remove(message) {
    const i = this.messages.indexOf(message)
    if (i >= 0) this.messages.splice(i, 1)
  }
  /** Copies for one request. The interruption note rides on the last user turn of this
   *  request only: a page has no system role, and a note kept in history would have her
   *  apologising for an interruption several turns old. */
  forRequest() {
    const out = this.messages.map(({ role, content }) => ({ role, content }))
    const last = out[out.length - 1]
    if (this.interrupted && last?.role === 'user') {
      last.content += `\n\n(Note from the app, not said by the person: ${INTERRUPTION_NOTE})`
    }
    return out
  }
  #add(message) {
    this.messages.push(message)
    let chars = this.messages.reduce((n, m) => n + m.content.length, 0)
    while (this.messages.length > 1 && (this.messages.length > this.maxMessages || chars > this.maxChars)) {
      chars -= this.messages.shift().content.length
    }
    return message
  }
}
