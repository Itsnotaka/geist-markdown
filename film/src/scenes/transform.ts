import doc from '../glyphs.json'
import { el, rng } from '../engine/dom'
import { curves } from '../engine/motion'
import type { SceneCtx } from '../engine/stage'

/** Raw markdown is typed and the font is applied. The page tilts to an isometric view and splits into
 *  layers: text, blocks, styles, page. Every letter rises through them to where the font puts it.
 *  The box narrows, the font wraps the text again, and the view returns to flat.
 *  The document and its states come from scripts/glyphs.py. */
export interface TransformScene {
  type: 'transform'
  duration: number
  /** Top left corner of the page when flat, stage px. */
  x: number
  y: number
  /** Font size of the typed markdown, and of the rendering. */
  rawSize: number
  size: number
  /** Width the box narrows to, in ems. It starts at the measure in scripts/glyphs.py. */
  narrow: number
  /** The line of CSS that is typed below. */
  css: string
  /** Isometric view: turn in degrees (x, y, z), zoom, and distance between layers in px. */
  iso: { turn: [number, number, number]; zoom: number; gap: number }
  /** Beats in seconds, start and end. */
  at: Record<'type' | 'css' | 'tilt' | 'rise' | 'narrow' | 'flat' | 'out', [number, number]>
}

const SVG = 'http://www.w3.org/2000/svg'
const LAYERS = ['Text', 'Blocks', 'Styles', 'Page']
const TOP = LAYERS.length - 1
const clamp = (p: number) => Math.min(1, Math.max(0, p))
const mix = (a: number, b: number, p: number) => a + (b - a) * p
const span = (t: number, [from, to]: [number, number]) => clamp((t - from) / (to - from))

function svg(tag: string, parent: Element, attributes: Record<string, string | number> = {}, text = '') {
  const node = document.createElementNS(SVG, tag)
  for (const [k, v] of Object.entries(attributes)) node.setAttribute(k, String(v))
  node.textContent = text
  parent.appendChild(node)
  return node
}

export const transform = {
  build(ctx: SceneCtx, cfg: TransformScene) {
    const { tl, W, H } = ctx
    const { x, y, rawSize, size, iso, at } = cfg
    const wrap = el('div', '', ctx.el)
    Object.assign(wrap.style, { position: 'absolute', inset: '0' })
    const canvas = svg('svg', wrap, { width: W, height: H, style: 'position: absolute; inset: 0' })
    const lines = doc.text.split('\n')
    const [pageW, pageH] = [doc.measure * size, doc.height * size + 20]

    // One hairline sheet per layer, with its name on the near edge.
    const sheets = LAYERS.map((name) => {
      const group = svg('g', canvas)
      const sheet = svg('rect', group, { x: x - 40, y: y - 40, width: pageW + 80, height: pageH + 80, fill: '#000', stroke: '#4a4a4a', 'stroke-width': 2 })
      const label = svg('text', group, { x: x - 40, y: y - 60, fill: 'var(--dim)', 'font-family': 'Geist', 'font-size': 44 }, name)
      return { group, sheet, label }
    })
    const [text, blocks, styles, page] = sheets.map((s) => s.group)

    // The real thing: one text node, set in the font.
    const live = el('div', 'markdown', wrap, '\u240a' + doc.text.replaceAll('\n', '\u240a').replaceAll(' ', '\u00a0'))
    Object.assign(live.style, { left: '0', top: '0', fontSize: `${size}px`, transformOrigin: '0 0' })
    const flight = svg('svg', wrap, { width: W, height: H, style: 'position: absolute; inset: 0' })

    const ink = doc.glyphs.map((g) => {
      const node = svg('g', g.size ? flight : page, { fill: 'var(--fg)' })
      for (const p of g.paths) svg('path', node, p.fill ? p : { d: p.d })
      return { ...g, node, x: x + g.x * size, y: y + g.y * size }
    })
    const mono = { fill: 'var(--fg)', 'font-family': 'Geist Mono', 'font-size': rawSize }
    const random = rng(4)
    let index = 0
    const letters = lines.flatMap((line, row) =>
      [...`${line}\n`].map((char, col) => {
        const i = index++
        const own = ink.find((g) => g.i === i && g.size)
        const from = { x: x + col * rawSize * 0.6, y: y + rawSize + row * rawSize * 1.55 }
        const visible = char.trim() !== ''
        const face = doc.faces[i]
        return {
          own, from,
          to: own ?? from,
          raw: visible ? svg('text', text, { ...mono, ...from }, char) : undefined,
          moving: visible && own ? svg('text', flight, mono, char) : undefined,
          // the typeface the parser chose, or a dot for a marker that will not be drawn
          face: visible ? svg('text', styles, { ...mono, ...from, fill: face === 'R' ? '#5c5c5c' : face ? '#52a8ff' : '#3a3a3a' }, face ? face[0] : '·') : undefined,
          delay: (0.75 * row) / lines.length + (0.25 * col) / 45,
        }
      }),
    )
    const bars = lines.flatMap((line, row) => {
      if (!line) return []
      const [left, top] = [x, y + rawSize * (0.12 + row * 1.55)]
      const group = svg('g', blocks)
      svg('rect', group, { x: left, y: top, width: line.length * rawSize * 0.6 + 12, height: rawSize * 1.2, fill: '#101010', stroke: '#52a8ff', 'stroke-width': 2 })
      svg('text', group, { ...mono, x: left + 16, y: top + rawSize * 0.9, 'font-size': rawSize * 0.8, fill: '#52a8ff' }, doc.blocks[row])
      return { group, delay: (0.75 * row) / lines.length }
    })

    const typed = letters.map((_, i) => at.type[0] + ((i + random() * 0.8) / letters.length) * (at.type[1] - at.type[0]))
    const caret = el('div', '', wrap)
    Object.assign(caret.style, { position: 'absolute', width: '3px', height: `${rawSize * 1.25}px`, background: 'var(--fg)' })
    const css = el('div', 'css', wrap)
    Object.assign(css.style, { left: `${x}px`, top: `${H - 122}px` })
    const box = el('div', 'css', wrap)
    Object.assign(box.style, { right: `${x}px`, top: `${H - 122}px`, padding: '0 16px', background: 'var(--bg)' })

    typed.forEach((t, i) => i % 5 === 0 && ctx.cue('key', t, { pan: letters[i].from.x / W - 0.5, gain: 0.5 + random() * 0.5 }))
    for (let i = 0; i < cfg.css.length; i += 2) ctx.cue('key', mix(...at.css, i / cfg.css.length), { gain: 0.9 })
    const sweep = ([from, to]: [number, number], gain: number) => ctx.cue('sweep', from, { dur: to - from + 0.2, gain })
    sweep(at.tilt, 0.7)
    sweep(at.rise, 1)
    sweep(at.narrow, 0.5)
    sweep(at.flat, 0.7)
    ;[146.8, 164.8, 185, 220].forEach((pitch, i) => ctx.cue('note', mix(at.rise[0], at.rise[1], i / TOP) + 0.1, { pitch, dur: 1.2, gain: 0.5 }))

    ctx.onFrame((t) => {
      const back = curves.glide(span(t, at.flat))
      const tilt = curves.glide(span(t, at.tilt)) - back
      const rise = span(t, at.rise)
      const landed = rise >= 1

      // An orthographic camera is a 2D matrix per layer, so everything stays vector sharp.
      const [ax, ay, az] = iso.turn.map((d) => (d * tilt * Math.PI) / 180)
      const [sx, cx, sy, cy, sz, cz] = [Math.sin(ax), Math.cos(ax), Math.sin(ay), Math.cos(ay), Math.sin(az), Math.cos(az)]
      const zoom = mix(1, iso.zoom, tilt)
      const m = [cy * cz, -cy * sz, cx * sz + sx * sy * cz, cx * cz - sx * sy * sz].map((v) => v * zoom)
      const up = [(sx * sz - cx * sy * cz) * zoom, (sx * cz + cx * sy * sz) * zoom]
      const width = mix(doc.measure, cfg.narrow, curves.glide(span(t, at.narrow)))
      const focus = TOP * curves.glide(rise) // the camera follows the letters up
      const [midX, midY] = [x + mix(pageW, width * size, 0.5) / 2, y + pageH / 2]
      const place = (px: number, py: number, layer: number) => {
        const [dx, dy, h] = [px - midX, py - midY, (layer - focus) * iso.gap * clamp(tilt * 1.2)]
        return [mix(midX, W / 2, tilt) + m[0] * dx + m[2] * dy - up[0] * h, mix(midY, H / 2 - 10, tilt) + m[1] * dx + m[3] * dy - up[1] * h]
      }
      const matrix = (px: number, py: number, layer: number, scale = 1) => `matrix(${[...m.map((v) => v * scale), ...place(px, py, layer)].map((v) => v.toFixed(4)).join(' ')})`

      sheets.forEach(({ group, sheet, label }, i) => {
        group.setAttribute('transform', matrix(0, 0, i))
        const near = i === 0 ? 1 - back * 4 : i === TOP ? 1 : clamp(tilt * 3 - 0.5) - back * 4
        group.setAttribute('opacity', String(clamp(near)))
        sheet.setAttribute('fill-opacity', String((i === TOP ? 0.9 : 0.8) * clamp((focus - i + 0.7) * 2))) // clear until the letters arrive
        sheet.setAttribute('stroke-opacity', String(clamp(tilt * 2)))
        label.setAttribute('opacity', String(clamp(tilt * 3 - 2)))
      })
      sheets[TOP].sheet.setAttribute('width', String(width * size + 80))
      const line = 1.6 * size * clamp((doc.measure - width) / (doc.measure - cfg.narrow)) // the text wraps to one more line
      sheets[TOP].sheet.setAttribute('height', String(pageH + 80 + line))

      live.style.visibility = landed ? 'inherit' : 'hidden'
      flight.style.visibility = landed ? 'hidden' : 'inherit'
      const progress = (delay: number) => clamp((rise - delay * 0.45) / 0.55)
      for (const { group, delay } of bars) group.setAttribute('opacity', String(clamp((progress(delay) - 0.2) * 5)))
      for (const [i, { own, from, to, raw, moving, face, delay }] of letters.entries()) {
        const p = curves.travel(progress(delay))
        raw?.setAttribute('opacity', String(t < typed[i] ? 0 : mix(1, 0.45, clamp(p * 4))))
        face?.setAttribute('opacity', String(clamp((p - 0.5) * 5)))
        if (landed || !own) continue
        const grown = (size * own.size) / rawSize
        const shown = clamp((p - 0.6) / 0.3)
        const [px, py] = [mix(from.x, to.x, p), mix(from.y, to.y, p)]
        moving?.setAttribute('transform', matrix(px, py, TOP * p, mix(1, grown, p)))
        moving?.setAttribute('opacity', String(p > 0 ? 1 - shown : 0))
        own.node.setAttribute('transform', matrix(px, py, TOP * p, (mix(1 / grown, 1, p) * size) / doc.em))
        own.node.setAttribute('opacity', String(shown))
      }
      // panels, boxes, and bullets have no typed counterpart: they fade in as the letters land
      for (const g of ink) {
        if (g.size) continue
        g.node.setAttribute('transform', `translate(${g.x} ${g.y}) scale(${size / doc.em})`)
        g.node.setAttribute('opacity', landed ? '0' : String(clamp((rise - 0.75) / 0.22)))
      }
      live.style.width = `${width * size}px`
      live.style.fontVariationSettings = `"MEAS" ${width}`
      live.style.transform = matrix(x, y, TOP).replaceAll(' ', ', ')

      const last = typed.findLastIndex((when) => when <= t)
      const next = letters[Math.min(last + 1, letters.length - 1)].from
      const typing = t < at.css[0]
      const count = Math.round(span(t, at.css) * cfg.css.length)
      Object.assign(caret.style, {
        visibility: t < at.tilt[0] ? 'inherit' : 'hidden',
        left: `${typing ? next.x : x + count * 21.6 + 4}px`,
        top: `${typing ? next.y - rawSize : H - 118}px`,
      })
      css.textContent = cfg.css.slice(0, count)
      css.style.opacity = String(1 - span(t, [at.tilt[0], at.tilt[0] + 0.3]))
      box.textContent = `width: ${Math.round(width * size)}px;`
      box.style.opacity = String(span(t, [at.narrow[0] - 0.4, at.narrow[0] - 0.1]) - span(t, [at.flat[0], at.flat[0] + 0.3]))
    })
    tl.to(wrap, { opacity: 0, duration: at.out[1] - at.out[0], ease: 'settle' }, at.out[0])
  },
}
