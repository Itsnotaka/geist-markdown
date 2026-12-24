// A server component: the highlighter stays on the server.
import { create } from 'contender'

const { html } = await create({})

export const Document = ({ md, lazy }) => (
  <div id="document" className={`prose ${lazy ? 'lazy' : 'complete'}`} dangerouslySetInnerHTML={{ __html: html(md) }} />
)
