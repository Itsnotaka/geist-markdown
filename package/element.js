// <geist-markdown text="# Hi">, or with the markdown as its content, or with <div class="markdown"> and html() from a server.
import { render } from './render.js'

const Base = typeof HTMLElement === 'undefined' ? class {} : HTMLElement       // a server may import this too

export class GeistMarkdown extends Base {
  static observedAttributes = ['text', 'streaming', 'eager', 'size', 'palette']
  #el
  #text

  connectedCallback() {
    // The parser may not have reached the content yet.
    if (document.readyState === 'loading') return document.addEventListener('DOMContentLoaded', () => this.#start(), { once: true })
    this.#start()
  }
  attributeChangedCallback(name, _, value) {
    if (name === 'text') this.#text = value ?? ''
    this.#draw()
  }

  get text() { return this.#text ?? '' }
  set text(text) {
    this.#text = String(text ?? '')
    this.#draw()
  }
  get streaming() { return this.hasAttribute('streaming') }
  set streaming(on) { this.toggleAttribute('streaming', !!on) }

  #start() {
    if (this.#el || !this.isConnected) return
    // A framework may have set the property before this class was known.
    if (Object.hasOwn(this, 'text')) {
      const { text } = this
      delete this.text
      this.#text = String(text ?? '')
    }
    this.#el = this.querySelector(':scope > .markdown')
    if (!this.#el) {
      this.#text ??= this.textContent.replace(/^\n/, '').trimEnd()
      this.#el = document.createElement('div')
      this.#el.className = 'markdown'
      this.replaceChildren(this.#el)
    }
    this.#draw()
  }
  #draw() {
    if (!this.#el) return
    this.#el.style.setProperty('--size', this.getAttribute('size')?.replace(/^[\d.]+$/, '$&px') ?? '')
    this.#el.style.fontPalette = this.getAttribute('palette') ?? ''
    if (this.#text === undefined) render(this.#el)
    else render(this.#el, this.#text + (this.streaming ? '\u258d' : ''), { lazy: !this.hasAttribute('eager') })
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('geist-markdown')) customElements.define('geist-markdown', GeistMarkdown)
