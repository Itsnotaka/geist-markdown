// The pieces of app/render.js, one under the other, must draw what one text node draws: same glyphs, same places.
import { readFileSync } from 'node:fs'
import * as hb from 'harfbuzzjs'
import { flat } from '../app/flat.js'
import { demo } from '../app/sample.ts'
import { shaped, split } from '../app/render.js'

const face = new hb.Face(new hb.Blob(new Uint8Array(readFileSync(new URL('../public/GeistMarkdown.ttf', import.meta.url))).buffer))
const font = new hb.Font(face)
const buffer = new hb.Buffer()
const names = new Map()
const name = id => names.get(id) ?? (names.set(id, font.glyphName(id)), names.get(id))

function shape(text) {
  buffer.reset()
  buffer.addText(text)
  buffer.guessSegmentProperties()
  hb.shape(font, buffer)
  let pen = 0
  const ink = []
  for (const g of buffer.getGlyphInfosAndPositions()) {
    const n = name(g.codepoint)
    if (/^d\.(?!line\.P0)/.test(n)) ink.push([n, g.yOffset, pen + g.xOffset])
    pen += g.xAdvance
  }
  return { ink, height: pen }
}

let seed = 1
const random = n => (seed = (seed * 48271) % 2147483647) % n
const pick = list => list[random(list.length)]

const words = 'the **font** parses `code` and *text* with [links](https://a.b/c) in it, 42 times ~~or~~ more: a_b ** _x_ \\* | 🚀 — "q" // -- /* # - 1.'.split(' ')
const line = () => Array.from({ length: 1 + random(14) }, () => pick(words)).join(' ')
const lines = (n, f) => Array.from({ length: 1 + random(n) }, f).join('\n')
const indent = () => ' '.repeat(random(7))
const gap = () => pick(['\n', '\n\n', '\n\n', '\n\n', '\n\n\n', '\n \n', '\n\n  \n'])
// No code line starts with a parenthesis: the font colors a name as a function when one follows it, even in the next fence.
const code = () => lines(8, () => indent() + pick([line(), 'foo', 'f(bar)', 'return f(1)', '/* a', '*/', '"""', '`a', '', '- x', '# y']))
const block = () => pick([
  () => '#'.repeat(1 + random(5)) + ' ' + line(), line, line, () => lines(3, line), () => indent() + line(),
  () => lines(5, () => indent() + pick(['- ', '* ', '+ ', '1. ', '12) ', '- [ ] ', '- [x] ', '-', '2.']) + line()),
  () => lines(3, () => '> ' + line()), () => pick(['---', '***', '* * *', '--', '- - -']),
  () => lines(4, () => `| ${pick(words)} | ${line().replaceAll('|', '')} |`).replace('\n', '\n| --- | --- |\n'),
  () => indent() + '```' + pick(['', 'js', 'python', 'sql', 'diff', 'text']) + '\n' + code() + pick(['\n```', '\n```', '\n  ```', '']),
  () => pick(['```', '````', '``', '`', '', ' ', '-', '1', '1.', '\\```', '> ```', '- ```']),
])()
const doc = n => Array.from({ length: n }, () => block() + gap()).join('')

let documents = 0, pieces = 0, failed = 0
function check(md, measure, size) {
  font.setVariations([new hb.Variation('MEAS', measure)])
  const cut = split(md, size)
  if (cut.join('') !== md) throw Error('text lost')
  const whole = shape(flat(md, false)), ink = []
  let height = 0
  cut.forEach((piece, i) => {
    const part = shape(shaped(piece, i, false))
    for (const [n, x, y] of part.ink) ink.push([n, x, y + height])
    height += part.height
  })
  documents++
  pieces += cut.length
  if (height === whole.height && JSON.stringify(ink) === JSON.stringify(whole.ink)) return
  process.exitCode = 1
  if (!failed++) {
    const i = ink.findIndex((g, i) => `${g}` !== `${whole.ink[i]}`)
    console.log({ md: md.slice(-300), cut: cut.map(p => p.slice(0, 40)), heights: [whole.height, height], at: i, want: whole.ink[i], got: ink[i] })
  }
}

const count = +(process.argv[2] ?? 600)
for (let i = 0; i < count; i++) check(doc(4 + random(30)) + pick(['', '', '\u258d']), pick([12, 23, 40, 64]), pick([0, 0, 200, undefined]))
console.log(`render: ${documents} random documents in ${pieces} pieces, ${failed} differ`)

// every state of a reply that arrives one character at a time
documents = pieces = failed = 0
const file = process.argv[3], reply = file ? readFileSync(file, 'utf8') : demo
for (let i = 1; i <= reply.length; i++) check(reply.slice(0, i) + (i < reply.length ? '\u258d' : ''), 40, file ? undefined : 0)
console.log(`render: ${documents} streamed states in ${pieces} pieces, ${failed} differ`)
process.exit(process.exitCode)
