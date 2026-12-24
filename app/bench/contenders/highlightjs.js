import hljs from 'highlight.js/lib/core'
import diff from 'highlight.js/lib/languages/diff'
import sql from 'highlight.js/lib/languages/sql'
import typescript from 'highlight.js/lib/languages/typescript'
import { withHighlighter } from '../marked.js'

export async function create() {
  hljs.registerLanguage('diff', diff)
  hljs.registerLanguage('sql', sql)
  hljs.registerLanguage('ts', typescript)
  return withHighlighter((code, language) => `<pre><code class="hljs">${hljs.highlight(code, { language }).value}</code></pre>\n`)
}
