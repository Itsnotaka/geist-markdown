import doc from '../glyphs.json'
import { el, rng } from '../engine/dom'
import { curves } from '../engine/motion'
import type { SceneCtx } from '../engine/stage'

/** Raw markdown is typed, the font is applied, and every letter travels to where the font puts it.
 *  Then the box narrows and the font wraps the text again. The document is in scripts/glyphs.py. */
export interface TransformScene {
  type: 'transform'
  duration: number
  /** Top left corner of the text, stage px. */
  x: number
  y: number
  /** Font size of the typed markdown, and of the rendering. */
  rawSize: number
  size: number
  /** Width the box narrows to, in ems. It starts at the measure in scripts/glyphs.py. */
  narrow: number
  /** The line of CSS that is typed below. */
  css: string
  /** Beats in seconds. Pairs are start and end. */
  at: { type: [number, number]; css: [number, number]; morph: [number, number]; narrow: [number, number]; out: number }
}

const SVG = 'http://www.w3.org/2000/svg'
const clamp = (p: number) => Math.min(1, Math.max(0, p))
const mix = (a: number, b: number, p: number) => a + (b - a) * p
const span = (t: number, [from, to]: [number, number]) => clamp((t - from) / (to - from))

function svg(tag: string, parent: Element, attributes: Record<string, string | number> = {}) {
  const node = document.createElementNS(SVG, tag)
  for (const [k, v] of Object.entries(attributes)) node.setAttribute(k, String(v))
  parent.appendChild(node)
  return node
}

export const transform = {
  build(ctx: SceneCtx, cfg: TransformScene) {
    const { tl, W, H } = ctx
    const { x, y, rawSize, size, at } = cfg
    const wrap = el('div', '', ctx.el)
    Object.assign(wrap.style, { position: 'absolute', inset: '0' })
    const lines = doc.text.split('\n')

    // The real thing: one text node, set in the font.
    const live = el('div', 'markdown', wrap, '\u240a' + doc.text.replaceAll('\n', '\u240a').replaceAll(' ', '\u00a0'))
    Object.assign(live.style, { left: `${x}px`, top: `${y}px`, fontSize: `${size}px` })

    // Letters in flight: the typed character and the font's outline share one path and cross-fade.
    const flight = svg('svg', wrap, { width: W, height: H })
    flight.setAttribute('style', 'position: absolute; inset: 0')
    const ink = doc.glyphs.map((g) => {
      const node = svg('g', flight, { fill: 'var(--fg)' })
      for (const p of g.paths) svg('path', node, p.fill ? p : { d: p.d })
      return { ...g, node, x: x + g.x * size, y: y + g.y * size }
    })
    const random = rng(4)
    const advance = rawSize * 0.6
    const travel = 0.62 // share of the morph that one letter is moving for; the rest is stagger
    let index = 0
    const letters = lines.flatMap((line, row) =>
      [...`${line}\n`].map((char, col) => {
        const i = index++
        const own = ink.find((g) => g.i === i && g.size)
        const from = { x: x + col * advance, y: y + rawSize + row * rawSize * 1.55 }
        // hidden markers follow the next letter the font does draw
        const to = own ?? ink.find((g) => g.i > i && g.size) ?? { ...from, size: 1 }
        const node = char.trim() ? svg('text', flight, { fill: 'var(--fg)', 'font-family': 'Geist Mono', 'font-size': rawSize }) : undefined
        if (node) node.textContent = char
        return { node, own, from, to, delay: (0.8 * row) / lines.length + (0.2 * col) / 45 }
      }),
    )
    const typed = letters.map((_, i) => at.type[0] + ((i + random() * 0.8) / letters.length) * (at.type[1] - at.type[0]))
    typed.forEach((t, i) => i % 5 === 0 && ctx.cue('key', t, { pan: letters[i].from.x / W - 0.5, gain: 0.5 + random() * 0.5 }))

    const caret = el('div', '', wrap)
    Object.assign(caret.style, { position: 'absolute', width: '3px', height: `${rawSize * 1.25}px`, background: 'var(--fg)' })
    const css = el('div', 'css', wrap)
    Object.assign(css.style, { left: `${x}px`, top: `${H - 122}px` })
    const edge = el('div', '', wrap)
    Object.assign(edge.style, { position: 'absolute', top: `${y - 20}px`, height: `${doc.height * size + 1.6 * size + 40}px`, width: '2px', background: 'var(--line)' })

    for (let i = 0; i < cfg.css.length; i += 2) ctx.cue('key', mix(...at.css, i / cfg.css.length), { gain: 0.9 })
    ctx.cue('sweep', at.morph[0], { dur: at.morph[1] - at.morph[0] + 0.2 })
    ctx.cue('note', at.morph[1] - 0.15, { pitch: 220, gain: 0.8 })
    ctx.cue('sweep', at.narrow[0], { dur: at.narrow[1] - at.narrow[0], gain: 0.6 })

    ctx.onFrame((t) => {
      const morph = span(t, at.morph)
      const done = morph >= 1
      live.style.visibility = done ? 'inherit' : 'hidden'
      flight.style.visibility = done ? 'hidden' : 'inherit'

      if (!done) {
        for (const [i, { node, own, from, to, delay }] of letters.entries()) {
          const p = curves.travel(clamp((morph - delay * (1 - travel)) / travel))
          const [px, py] = [mix(from.x, to.x, p), mix(from.y, to.y, p)]
          const grown = (size * to.size) / rawSize
          const shown = own ? clamp((p - 0.35) / 0.3) : 0
          node?.setAttribute('transform', `translate(${px} ${py}) scale(${mix(1, grown, p)})`)
          node?.setAttribute('opacity', String(t < typed[i] ? 0 : own ? 1 - shown : 1 - clamp(p / 0.5)))
          own?.node.setAttribute('transform', `translate(${px} ${py}) scale(${(mix(1 / grown, 1, p) * size) / doc.em})`)
          own?.node.setAttribute('opacity', String(shown))
        }
        // panels, boxes, and bullets have no typed counterpart: they fade in under the letters as they land
        for (const g of ink) {
          if (g.size) continue
          g.node.setAttribute('transform', `translate(${g.x} ${g.y}) scale(${size / doc.em})`)
          g.node.setAttribute('opacity', String(curves.travel(clamp((morph - 0.55) / 0.4))))
        }
      }

      const last = typed.findLastIndex((when) => when <= t)
      const next = letters[Math.min(last + 1, letters.length - 1)].from
      const typing = t < at.css[0]
      const count = Math.round(span(t, at.css) * cfg.css.length)
      Object.assign(caret.style, {
        visibility: t < at.morph[0] ? 'inherit' : 'hidden',
        left: `${typing ? next.x : x + count * 21.6 + 4}px`,
        top: `${typing ? next.y - rawSize : H - 118}px`,
      })

      const width = mix(doc.measure, cfg.narrow, curves.glide(span(t, at.narrow)))
      live.style.width = `${width * size}px`
      live.style.fontVariationSettings = `"MEAS" ${width}`
      edge.style.left = `${x + width * size + 24}px`
      edge.style.opacity = String(span(t, [at.narrow[0] - 0.3, at.narrow[0]]))
      css.textContent = t < at.narrow[0] - 0.15 ? cfg.css.slice(0, count) : `width: ${Math.round(width * size)}px;`
    })
    tl.to(wrap, { opacity: 0, duration: ctx.dur - at.out, ease: 'settle' }, at.out)
  },
}
