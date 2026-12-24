/** `<geist-markdown>`. Importing this module defines it. Attributes: text, streaming, eager, size, palette. */
export class GeistMarkdown extends HTMLElement {
  text: string
  streaming: boolean
}

declare global {
  interface HTMLElementTagNameMap {
    'geist-markdown': GeistMarkdown
  }
}
