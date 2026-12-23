import doc from '../glyphs.json'
import { el, rng } from '../engine/dom'
import { curves } from '../engine/motion'
import type { SceneCtx } from '../engine/stage'

/** One slanted shot. Markdown streams onto a page, token by token: one text node, set in the font, with the caret.
 *  The finished page lifts, line by line, onto a sheet per theme. The camera leaves the stack for the title.
 *  The document, its positions and the theme colors come from scripts/glyphs.py. */
export interface ClimbScene {
  type: 'climb'
  duration: number
  /** Font size of the page. */
  size: number
  /** Isometric view: turn in degrees (x, y, z), and distance between sheets in px. */
  iso: { turn: [number, number, number]; gap: number }
  /** From the lowest up, each with a palette from glyphs.json. The text streams onto the first. */
  sheets: { name: string; palette: keyof typeof doc.palettes; bg: string; fg: string; line: string }[]
  title: { lines: string[]; url: string; size: number }
  /** Camera moves, one after another: when, the height in sheets, the part of the page in the middle (0 top, 1 bottom), and zoom. */
  camera: { at: [number, number]; level: number; down: number; zoom: number }[]
  /** Seconds. stream: first and last token. lifts: first sheet to the second, to the third… */
  at: { stream: [number, number]; lifts: [number, number][]; title: number; url: number }
}

const SVG = 'http://www.w3.org/2000/svg'
const PAD = 44
const clamp = (p: number) => Math.min(1, Math.max(0, p))
const mix = (a: number, b: number, p: number) => a + (b - a) * p
const span = (t: number, [from, to]: [number, number]) => clamp((t - from) / (to - from || 1))
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const blend = (a: string, b: string, p: number) => `rgb(${rgb(a).map((v, i) => Math.round(mix(v, rgb(b)[i], p))).join(' ')})`

function svg(tag: string, parent: Element, attributes: Record<string, string | number> = {}, text = '') {
  const node = document.createElementNS(SVG, tag)
  for (const [k, v] of Object.entries(attributes)) node.setAttribute(k, String(v))
  node.textContent = text
  parent.appendChild(node)
  return node
}

export const climb = {
  build(ctx: SceneCtx, cfg: ClimbScene) {
    const { W, H } = ctx
    const { size, iso, sheets, at } = cfg
    const [pageW, pageH] = [doc.measure * size, doc.height * size]
    const layer = () => svg('svg', ctx.el, { width: W, height: H, style: 'position: absolute; inset: 0' })
    const style = el('style', '', ctx.el)
    const themes = Object.entries(doc.palettes).filter(([name]) => name !== 'dark')
    style.textContent = themes.map(([name, colors]) => `@font-palette-values --${name} { font-family: "Geist Markdown"; override-colors: ${colors.map((c, i) => `${i} ${c}`).join(', ')}; }`).join('\n')

    // A hairline sheet per layer, its color painted from the top down, and its name on the near edge.
    const planes = sheets.map((sheet) => {
      const canvas = layer()
      const group = svg('g', canvas)
      const box = { x: -PAD, y: -PAD, width: pageW + 2 * PAD, height: pageH + 2 * PAD }
      const paint = svg('rect', group, { ...box, fill: sheet.bg })
      svg('rect', group, { ...box, fill: 'none', stroke: sheet.line, 'stroke-width': 2 })
      const label = svg('text', group, { x: -PAD, y: -PAD - 18, fill: 'var(--dim)', 'font-family': 'Geist', 'font-size': 40 }, sheet.name)
      const live = el('div', 'markdown', ctx.el)
      Object.assign(live.style, { left: '0', top: '0', fontSize: `${size}px`, width: `${pageW}px`, color: sheet.fg, transformOrigin: '0 0' })
      live.style.setProperty('font-palette', sheet.palette === 'dark' ? 'dark' : `--${sheet.palette}`)
      live.style.fontVariationSettings = `"MEAS" ${doc.measure}`
      return { canvas, group, paint, label, live }
    })
    const flight = layer()

    // Tokens of up to four characters, as a model sends them.
    const text = [...doc.text]
    const random = rng(4)
    const tokens = doc.text.match(/[\u240a\u00a0]*[^\u240a\u00a0]{1,4}|[\u240a\u00a0]+$/gu)!
    let end = 0
    const stream = tokens.map((token, i) => ({ t: mix(...at.stream, (i + random() * 0.7) / tokens.length), end: (end += [...token].length) }))
    const shown = (n: number, caret: boolean) => ((n ? text.slice(0, n).join('') : '\u240a') + (caret ? '\u258d' : '')).padEnd(33, '\u202f')

    // The finished page lifts from sheet to sheet.
    const lifts = at.lifts.map((when, k) => {
      const [from, to] = [sheets[k], sheets[k + 1]]
      const [a, b] = [doc.palettes[from.palette], doc.palettes[to.palette]]
      const shapes = doc.page.map((g) => {
        const node = svg('g', flight)
        const paths = g.paths.map((p) => ({ node: svg('path', node, { d: p.d }), a: p.color < 0 ? from.fg : a[p.color], b: p.color < 0 ? to.fg : b[p.color] }))
        return { node, paths, x: g.x * size, y: g.y * size, delay: (0.8 * g.row) / (doc.rows - 1) + (g.rigid ? 0 : (0.2 * g.x) / doc.measure) }
      })
      return { when, shapes }
    })

    const title = layer()
    const words = cfg.title.lines.flatMap((line, row) => {
      // measured once, whole, so each word sits where the line puts it
      const probe = svg('text', title, { class: 'headline', 'font-size': cfg.title.size }, line) as SVGTextElement
      let start = 0
      const parts = line.split(' ').map((word) => {
        const x = probe.getStartPositionOfChar(start).x
        start += word.length + 1
        return { node: svg('text', title, { class: 'headline', 'font-size': cfg.title.size }, word), x, y: (row + 0.8) * cfg.title.size, size: 1 }
      })
      const width = probe.getComputedTextLength()
      probe.remove()
      return parts.map((p) => ({ ...p, width }))
    })
    const url = svg('text', title, { class: 'url', 'font-size': 52 }, cfg.title.url)
    const block = { w: Math.max(...words.map((w) => w.width)), h: cfg.title.lines.length * cfg.title.size + 110 }

    stream.forEach(({ t }) => ctx.cue('key', t, { pan: random() * 0.4 - 0.2, gain: 0.4 + random() * 0.4 }))
    const sweep = ([from, to]: [number, number], gain: number) => ctx.cue('sweep', from, { dur: to - from + 0.2, gain })
    at.lifts.forEach((when, i) => {
      sweep(when, 1)
      ctx.cue('note', when[1] - 0.25, { pitch: [146.8, 185][i], dur: 1.6, gain: 0.7 })
    })
    sweep(cfg.camera.at(-1)!.at, 0.8)
    ;[220, 277.2, 329.6].forEach((pitch, i) => ctx.cue('note', at.title + 0.15 + i * 0.09, { pitch, dur: 1.5, pan: (i - 1) * 0.4 }))

    // An orthographic camera is a 2D matrix per sheet, so everything stays vector sharp.
    const [sx, cx, sy, cy, sz, cz] = iso.turn.flatMap((d) => [Math.sin((d * Math.PI) / 180), Math.cos((d * Math.PI) / 180)])
    const axes = [cy * cz, -cy * sz, cx * sz + sx * sy * cz, cx * cz - sx * sy * sz]
    const up = [sx * sz - cx * sy * cz, sx * cz + cx * sy * sz]
    const titleLevel = cfg.camera.at(-1)!.level

    ctx.onFrame((t) => {
      const view = { ...cfg.camera[0] }
      for (const move of cfg.camera.slice(1)) {
        const p = curves.glide(span(t, move.at))
        for (const key of ['level', 'down', 'zoom'] as const) view[key] = mix(view[key], move[key], p)
      }
      const m = axes.map((v) => v * view.zoom)
      const place = (px: number, py: number, level: number) => {
        const [dx, dy, h] = [px - pageW / 2, py - pageH * view.down, (level - view.level) * iso.gap * view.zoom]
        return [W / 2 + m[0] * dx + m[2] * dy - up[0] * h, H / 2 + m[1] * dx + m[3] * dy - up[1] * h]
      }
      const matrix = (px: number, py: number, level: number, scale = 1) => `matrix(${[...m.map((v) => v * scale), ...place(px, py, level)].map((v) => v.toFixed(4)).join(' ')})`

      const arrived = stream.findLast((token) => token.t <= t)?.end ?? 0
      const near = (i: number) => clamp((t - at.lifts[Math.max(i - 1, 0)][0] + 0.35) / 0.4) // a sheet appears just before its lift
      planes.forEach(({ canvas, group, paint, label, live }, i) => {
        const rise = i ? span(t, at.lifts[i - 1]) : 1
        canvas.style.visibility = (!i || near(i)) && place(0, 0, i)[1] < 3 * H ? 'inherit' : 'hidden'
        group.setAttribute('transform', matrix(0, 0, i))
        group.setAttribute('opacity', String(i ? near(i) : 1))
        label.setAttribute('opacity', String(near(i)))
        paint.setAttribute('height', String((pageH + 2 * PAD) * (i ? clamp((rise - 0.22) / 0.5) : 1)))
        live.textContent = i ? shown(text.length, false) : shown(arrived, t < at.stream[1] + 0.25)
        live.style.visibility = rise >= 1 && canvas.style.visibility !== 'hidden' ? 'inherit' : 'hidden'
        live.style.opacity = String(i < sheets.length - 1 ? mix(1, 0.45, clamp(span(t, at.lifts[i]) / 0.5)) : 1) // the page above takes over
        live.style.transform = matrix(0, 0, i).replaceAll(' ', ', ')
      })

      lifts.forEach(({ when, shapes }, k) => {
        const rise = span(t, when)
        for (const { node, paths, x, y, delay } of shapes) {
          const linear = clamp((rise - delay * 0.45) / 0.55)
          const flying = linear > 0 && rise < 1
          node.setAttribute('visibility', flying ? 'inherit' : 'hidden')
          if (!flying) continue
          const p = curves.travel(linear)
          node.setAttribute('transform', matrix(x, y, k + p, size / doc.em))
          for (const path of paths) path.node.setAttribute('fill', blend(path.a, path.b, clamp((p - 0.3) / 0.4)))
        }
      })

      const [left, topY] = [(pageW - block.w) / 2, pageH * cfg.camera.at(-1)!.down - block.h / 2]
      words.forEach(({ node, x, y }, i) => {
        const p = curves.settle(span(t, [at.title + i * 0.07, at.title + i * 0.07 + 0.9]))
        node.setAttribute('transform', matrix(left + x, topY + y, titleLevel - 0.25 * (1 - p)))
        node.setAttribute('opacity', String(p))
      })
      const p = curves.settle(span(t, [at.url, at.url + 0.8]))
      url.setAttribute('transform', matrix(left + 8, topY + block.h, titleLevel - 0.25 * (1 - p)))
      url.setAttribute('opacity', String(p))
    })
  },
}
