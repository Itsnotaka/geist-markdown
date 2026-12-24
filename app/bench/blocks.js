// marked and a highlighter, but an update only replaces the blocks that changed. render.js in the package does the same for
// the font, and apps that show chat replies do it for marked, so a benchmark that set innerHTML each time would handicap marked.
// Not for reference links: a definition in one block changes another.
import { marked } from 'marked'

export const split = md => marked.lexer(md).filter(token => token.type !== 'space').map(token => token.raw)

export function blockwise(contender) {
  let shown, blocks
  const mount = (el, md) => {
    contender.mount(el, md)
    shown = md
    blocks = null
  }
  return {
    ...contender,
    mount,
    update(el, md) {
      const old = blocks ?? split(shown ?? ''), now = split(md)
      if (old.length !== el.children.length) return mount(el, md)       // a block that is not one element
      const most = Math.min(old.length, now.length)
      let start = 0, end = 0
      while (start < most && old[start] === now[start]) start++
      while (end < most - start && old.at(-1 - end) === now.at(-1 - end)) end++
      for (let i = old.length - end; i-- > start;) el.children[i].remove()
      const html = now.slice(start, now.length - end).map(contender.html).join('')
      if (end) el.children[start].insertAdjacentHTML('beforebegin', html)
      else el.insertAdjacentHTML('beforeend', html)
      blocks = now
    },
  }
}
