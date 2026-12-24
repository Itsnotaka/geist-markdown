import { createHighlighter } from '@pierre/highlights/core'
import diff from '@pierre/highlights/langs/diff'
import sql from '@pierre/highlights/langs/sql'
import typescript from '@pierre/highlights/langs/typescript'
import theme from '@pierre/highlights/themes/github-light-default'
import { withHighlighter } from '../marked.js'

export async function create() {
  const highlighter = await createHighlighter({ langs: [diff, sql, typescript], themes: [theme] })
  const utf8 = new TextDecoder()
  return withHighlighter((code, lang) => utf8.decode(highlighter.codeToHtml(code, { lang, theme })))
}
