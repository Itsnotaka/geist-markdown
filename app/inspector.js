// Shapes the page's own text node with HarfBuzz and shows what each lookup did to it.
import * as hb from 'harfbuzzjs'
import { flat, isWebKit } from 'geist-markdown'
import passes from './passes.json'

const $ = id => document.getElementById(id)
const [out, panel, overlay] = ['out', 'panel', 'overlay'].map($)
const face = new hb.Face(new hb.Blob(await (await fetch('/GeistMarkdown.ttf')).arrayBuffer()))
const font = new hb.Font(face)
const down = -font.hExtents().descender

const html = s => String(s).replace(/[&<]/g, c => `&#${c.charCodeAt(0)};`)
const words = symbol => [symbol].flat(Infinity).join(' ')
const inspecting = () => document.body.classList.contains('inspecting')
const named = new Map(passes.map(pass => [String(pass.lookup), pass]))
let text = '', glyphs, steps, selected = 1

// The symbols and drawn glyphs of each character, by character index. A glyph is named after the first thing it stood for and
// reused by later passes, so `meanings` has what it stands for now: [symbol, state] for each symbol in it.
// Until the words are measured a symbol comes before its character, and the rest of a word has none: it shares that of the
// first letter. After that, a glyph behind each word has its width, or the room left on the line.
const byCharacter = (infos, meanings, measured) => {
  const row = Array.from({ length: text.length }, () => ({ symbols: [], drawn: [] }))
  let ahead = [], word = [], run = [], last
  for (const { codepoint, cluster } of infos) {
    const name = font.glyphName(codepoint), cell = row[cluster]
    if (/^\d/.test(name)) {
      const [id] = name.split(':', 1), symbols = meanings[id] ?? [[JSON.parse(name.slice(id.length + 1)), null]]
      if (!measured) symbols.forEach((symbol, i) => (ahead[i] ??= []).push(symbol))
      else if (last === 'letter' && /^(W|S|used)\b/.test(words(symbols[0][0]))) run.forEach(i => row[i].symbols.push(...symbols))
      else cell.symbols.push(...symbols)
      last = 'symbol'
      run = []
    } else if (/^(c[0-9a-f]{4,5}|d\.[A-Z]\w*(\.[0-9a-f]{4,5})?|newline|caret|joiner|fence\..*)$/.test(name)) {
      if (measured) {
        if (last !== 'symbol' || text[cluster] !== '\u00a0') run.push(cluster)     // a space where the line may break is in no word
      } else {
        const own = ahead.shift()
        cell.symbols = own ?? word
        word = cell.symbols.slice(-1)
      }
      if (name.startsWith('d.')) cell.drawn.push(name)
      last = 'letter'
    } else if (/^(d\.|feed)/.test(name)) cell.drawn.push(name)
  }
  return row
}

function shape() {
  if (!inspecting()) return
  text = out.textContent
  const style = getComputedStyle(out)
  const scale = parseFloat(style.fontSize) / face.upem
  const measure = parseFloat(style.fontVariationSettings.split(' ')[1])
  font.setVariations([new hb.Variation('MEAS', measure)])
  const buffer = new hb.Buffer()
  buffer.setClusterLevel(hb.ClusterLevel.CHARACTERS)
  buffer.addText(text)
  buffer.guessSegmentProperties()
  steps = []
  let positioning = false, meanings = {}
  buffer.setMessageFunc((b, _, message) => {
    positioning ||= message.startsWith('start table GPOS')
    const pass = !positioning && named.get(message.match(/^(?:end|skipped) lookup (\d+)/)?.[1])
    if (pass) {
      meanings = { ...meanings, ...pass.symbols }
      steps.push([pass.name, byCharacter(b.getGlyphInfos(), meanings, pass.name === 'spaces' || steps.some(([name]) => name === 'spaces'))])
    }
    return true
  })
  hb.shape(font, buffer)

  let pen = 0
  glyphs = buffer.getGlyphInfosAndPositions().map(g => {
    const { xBearing, yBearing, width, height } = font.glyphExtents(g.codepoint)
    const box = [g.yOffset + yBearing + height + down, pen + g.xOffset + xBearing, -height, width].map(v => v * scale)
    pen += g.xAdvance
    return { ...g, name: font.glyphName(g.codepoint), box }
  })
  const missing = new Set(glyphs.filter(g => !g.codepoint).map(g => String.fromCodePoint(text.codePointAt(g.cluster))))
  panel.innerHTML = `<p>${[
    `DOM: ${out.childNodes.length} text node, ${out.children.length} elements`,
    `Font: ${document.fonts.check(`16px ${style.fontFamily}`) ? 'loaded' : 'not loaded'}`,
    `MEAS: ${measure}`,
    `${text.length} characters, ${glyphs.length} glyphs, ${steps.length} passes`,
    `Height: browser ${out.offsetHeight} px, HarfBuzz ${Math.round(pen * scale)} px`,
    `Not in the font: ${html([...missing].join(' ')) || 'none'}`,
  ].map(s => `<span>${s}</span>`).join('')}</p><p id="picked"></p><table></table>`
  overlay.firstElementChild.setAttribute('d', outlines(glyphs))
  select(Math.min(selected, text.length - 1))
}

const outlines = list => list.filter(g => g.box[2] && g.box[3]).map(({ box: [x, y, w, h] }) => `M${x} ${y}h${w}v${h}h${-w}z`).join('')

function select(index) {
  if (/[\udc00-\udfff]/.test(text[index])) index--      // the second half of an emoji
  selected = index
  const own = glyphs.filter(g => g.cluster === index)
  overlay.lastElementChild.setAttribute('d', outlines(own))
  const code = text.codePointAt(index)
  $('picked').innerHTML = `<span>${html(JSON.stringify(String.fromCodePoint(code)))} U+${code.toString(16).padStart(4, '0')}</span>`
    + own.map(g => `<span>${g.name} at ${g.box[0].toFixed(1)}, ${g.box[1].toFixed(1)}</span>`).join('')

  const start = Math.max(0, text.lastIndexOf('\u240a', index))
  const end = (text.indexOf('\u240a', start + 1) + text.length + 1) % (text.length + 1)
  const columns = []
  for (let i = start; i < end; i += text.codePointAt(i) > 0xffff ? 2 : 1) columns.push(i)      // an emoji has two indices
  const row = (tag, title, cells) => `<tr><th>${title}</th>${cells.map((c, i) => `<${tag}${columns[i] === index ? ' class="on"' : ''}>${c}</${tag}>`).join('')}</tr>`
  let before = ''
  const rows = steps.map(([name, line]) => {
    const cells = columns.map(i => line[i]).map(({ symbols, drawn }) => {
      const shown = symbols.map(([symbol, state]) => html(words(symbol)) + (state === null ? '' : `<small>${html(words(state))}</small>`))
      return [...shown, ...drawn].join('<br>')
    })
    const same = cells.join() === before
    before = cells.join()
    return same ? '' : row('td', name, cells)
  })
  panel.querySelector('table').innerHTML = row('th', '', columns.map(i => html(String.fromCodePoint(text.codePointAt(i))))) + rows.join('')
  panel.scrollLeft = panel.querySelector('.on').offsetLeft - panel.clientWidth / 2
}

out.onclick = e => {
  if (!inspecting()) return
  const { left, top } = out.getBoundingClientRect()
  const [px, py] = [e.clientX - left, e.clientY - top]
  const distance = ({ box: [x, y, w, h] }) => Math.hypot(Math.max(x - px, 0, px - x - w), Math.max(y - py, 0, py - y - h))
  const letters = glyphs.filter(g => g.box[2] && !g.name.startsWith('d.fill'))
  select(letters.reduce((a, b) => distance(b) < distance(a) ? b : a).cluster)
}
$('source').onclick = $('source').onkeyup = () => {
  if (!inspecting()) return
  const rest = 'x'.repeat(33)      // long enough that flat() adds no padding
  const index = flat($('source').value.slice(0, $('source').selectionStart) + rest, isWebKit()).length - rest.length
  if (index < text.length) select(index)
}
new MutationObserver(shape).observe(out, { childList: true })
new ResizeObserver(shape).observe(out)
