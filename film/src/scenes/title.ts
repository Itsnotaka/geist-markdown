import gsap from 'gsap'
import { el, splitWords } from '../engine/dom'
import type { SceneCtx } from '../engine/stage'

/** The site's headline, word by word, with the address below. */
export interface TitleScene {
  type: 'title'
  duration: number
  x: number
  lines: string[]
  url: string
  at: { title: number; url: number }
}

export const title = {
  build(ctx: SceneCtx, cfg: TitleScene) {
    const { tl, H } = ctx
    const wrap = el('div', '', ctx.el)
    const words = cfg.lines.flatMap((line) => splitWords(el('div', 'headline', wrap), line))
    const url = el('div', 'url', wrap, cfg.url)
    Object.assign(wrap.style, { position: 'absolute', left: `${cfg.x}px`, top: `${Math.round((H - wrap.offsetHeight) / 2)}px` })
    gsap.set([...words, url], { opacity: 0, y: 36 })
    words.forEach((word, i) => tl.to(word, { opacity: 1, y: 0, duration: 0.7, ease: 'settle' }, cfg.at.title + i * 0.06))
    tl.to(url, { opacity: 1, y: 0, duration: 0.7, ease: 'settle' }, cfg.at.url)
    ;[220, 277.2, 329.6].forEach((pitch, i) => ctx.cue('note', cfg.at.title + 0.1 + i * 0.09, { pitch, dur: 2.2, pan: (i - 1) * 0.4 }))
  },
}
