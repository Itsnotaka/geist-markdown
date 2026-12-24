// What 'geist-markdown/react' is in a server component: HTML, and nothing for the client to load.
import { createElement } from 'react'
import { html } from './render.js'

// The caret at the end closes what is still open.
export const source = ({ text, children, streaming }) => [text ?? children].flat(Infinity).filter(part => part != null && typeof part !== 'boolean').join('') + (streaming ? '\u258d' : '')

export function boxed({ text, children, streaming, lazy, size, palette, className, ...rest }, box, inner) {
  const style = { '--size': typeof size === 'number' ? size + 'px' : size, fontPalette: palette }
  return createElement('div', { ...rest, ...box, className: className ? 'markdown-box ' + className : 'markdown-box' },
    createElement('div', { className: 'markdown', style, ...inner }))
}

export const Markdown = props => boxed(props, null, { dangerouslySetInnerHTML: { __html: html(source(props), { lazy: props.lazy }) } })
