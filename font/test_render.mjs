// The pieces of package/render.js, one under the other, must draw what one text node draws: same glyphs, same places.
import { readFileSync } from 'node:fs'
import * as hb from 'harfbuzzjs'
import { flat } from '../package/flat.js'
import { demo } from '../app/sample.ts'
import { cut, html, shaped, split } from '../package/render.js'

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

// The text of each piece in the page that html() writes. A server writes the text for WebKit, which has to do for all.
const served = md => html(md, { lazy: random(2) > 0 }).split('</div>').slice(0, -1)
  .map(piece => piece.replace(/^<div[^>]*>/, '').replace(/&#(\d+);/g, (_, code) => String.fromCharCode(code)))

let documents = 0, pieces = 0, failed = 0
function check(md, measure, size) {
  const cuts = split(md, size)
  if (cuts.join('') !== md) throw Error('text lost')
  const whole = compare(md, measure, cuts.map((piece, i) => shaped(piece, i, false)))
  if (size === undefined) compare(md, measure, served(md), whole)
}
function compare(md, measure, cut, whole) {
  font.setVariations([new hb.Variation('MEAS', measure)])
  whole ??= shape(flat(md, false))
  const ink = []
  let height = 0
  for (const piece of cut) {
    const part = shape(piece)
    for (const [n, x, y] of part.ink) ink.push([n, x, y + height])
    height += part.height
  }
  documents++
  pieces += cut.length
  if (height === whole.height && JSON.stringify(ink) === JSON.stringify(whole.ink)) return whole
  process.exitCode = 1
  if (!failed++) {
    const i = ink.findIndex((g, i) => `${g}` !== `${whole.ink[i]}`)
    console.log({ md: md.slice(-300), cut: cut.map(p => p.slice(0, 40)), heights: [whole.height, height], at: i, want: whole.ink[i], got: ink[i] })
  }
  return whole
}

const count = +(process.argv[2] ?? 600)
for (let i = 0; i < count; i++) check(doc(4 + random(30)) + pick(['', '', '\u258d']), pick([12, 23, 40, 64]), pick([0, 0, 200, undefined]))
console.log(`render: ${documents} random documents in ${pieces} pieces, ${failed} differ`)

// render() only reads what changed since the last version. It has to find the same pieces as a fresh start.
failed = 0
let versions = 0, read = 0
for (let i = 0; i < count; i++) {
  const size = pick([0, 0, 30, 100])
  let was = { md: doc(random(30)) }
  was = cut(was.md, size)
  for (let edit = 0; edit < 20; edit++) {
    const { md } = was, at = pick([md.length, md.length, random(md.length + 1), random(9)]), end = at + pick([0, 0, 1, 3, random(200)])
    const next = md.slice(0, at) + pick(['', '\n', '\n\n', 'x', '1', '.', ' ', '- ', '```', '\n```\n', '\u258d', line(), doc(3)]) + md.slice(end)
    const now = cut(next, size, was), fresh = cut(next, size)
    const text = (v, i) => v.md.slice(v.starts[i], v.starts[i + 1])
    const same = Array.from({ length: now.kept }, (_, i) => text(now, i) === text(was, i))
      .concat(Array.from({ length: now.same }, (_, i) => text(now, now.starts.length - 1 - i) === text(was, was.starts.length - 1 - i)))
    if (`${now.starts}` !== `${fresh.starts}` || same.includes(false) || now.kept + now.same > Math.min(now.starts.length, was.starts.length)) {
      process.exitCode = 1
      if (!failed++) console.log({ was: md.slice(-300), next: next.slice(-300), at, size, now, fresh })
    }
    versions++
    read += now.starts.length - now.kept - now.same
    was = now
  }
}
console.log(`render: ${versions} edits, ${(read / versions).toFixed(1)} pieces read again for each, ${failed} differ from a fresh start`)

// every state of a reply that arrives one character at a time
documents = pieces = failed = 0
const file = process.argv[3], reply = file ? readFileSync(file, 'utf8') : demo
for (let i = 1; i <= reply.length; i++) check(reply.slice(0, i) + (i < reply.length ? '\u258d' : ''), 40, file || i % 5 === 0 ? undefined : 0)
console.log(`render: ${documents} streamed states in ${pieces} pieces, ${failed} differ`)
process.exit(process.exitCode)
