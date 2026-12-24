// marked with a code highlighter, set up the way its users would: only the languages of the document, and code blocks
// that did not change are not highlighted again. Without that memory every edit would pay for every block.
import { Marked } from 'marked'

const loaded = new Set(['ts', 'sql', 'diff'])

export function withHighlighter(highlight) {
  let before = new Map(), now = new Map()
  const marked = new Marked({
    renderer: {
      code({ text, lang = '' }) {
        if (!highlight || !loaded.has(lang)) return false      // marked's own, without colors: highlighters throw at "sq", on its way to "sql"
        const key = `${lang}\n${text}`
        const html = now.get(key) ?? before.get(key) ?? highlight(text, lang)
        now.set(key, html)
        return html
      },
    },
  })
  const html = md => {
    before = now
    now = new Map()
    return marked.parse(md)
  }
  return {
    html(md) {      // nothing remembered: a new document
      now = new Map()
      return html(md)
    },
    mount(el, md) { el.innerHTML = this.html(md) },
    update(el, md) { el.innerHTML = html(md) },
  }
}
