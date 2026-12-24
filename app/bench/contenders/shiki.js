import diff from '@shikijs/langs-precompiled/diff'
import sql from '@shikijs/langs-precompiled/sql'
import typescript from '@shikijs/langs-precompiled/typescript'
import theme from 'shiki/themes/github-light-default.mjs'
import { createHighlighterCore } from 'shiki/core'
import { createJavaScriptRawEngine } from 'shiki/engine/javascript'
import { withHighlighter } from '../marked.js'

// Grammars whose expressions were compiled ahead of time, which start faster than those that Shiki compiles in the browser.
export async function create() {
  const shiki = await createHighlighterCore({ langs: [diff, sql, typescript], themes: [theme], engine: createJavaScriptRawEngine() })
  return withHighlighter((code, lang) => shiki.codeToHtml(code, { lang, theme: 'github-light-default' }))
}
