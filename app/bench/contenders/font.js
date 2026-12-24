import { html, render } from 'geist-markdown'

// lazy: whether the browser may skip what is off the screen. The HTML contenders get the choice in prose.css.
export async function create({ lazy = true } = {}) {
  const show = (el, md) => render(el, md, { lazy })
  return { html: md => html(md, { lazy }), mount: show, update: show }
}
