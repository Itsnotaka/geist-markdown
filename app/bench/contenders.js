// Each module exports create(): Promise<{ html(md), mount(el, md), update(el, md) }>.
//   html    a new document as HTML, for a server or a build
//   mount   a new document into an empty element
//   update  a new version of the document the element shows
export const contenders = [
  { id: 'font', name: 'Geist Markdown', className: 'markdown', load: () => import('./contenders/font.js') },
  { id: 'pierre', name: 'marked + Pierre Highlights', className: 'prose', load: () => import('./contenders/pierre.js') },
  { id: 'highlightjs', name: 'marked + highlight.js', className: 'prose', load: () => import('./contenders/highlightjs.js') },
  { id: 'shiki', name: 'marked + Shiki', className: 'prose', load: () => import('./contenders/shiki.js') },
]
// marked alone colors no code. It shows what the highlighters add.
export const plain = { id: 'marked', name: 'marked, no colors', className: 'prose', load: () => import('./contenders/marked.js') }
