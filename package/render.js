// Draws a document as a stack of pieces, with an element each. The result is that of one text node, but shaping takes
// time in proportion to the text, and this way the browser only shapes the pieces that changed and are near the screen.
// The font still does all the parsing. render() writes to the page and never reads its layout.
import { flat, isWebKit } from './flat.js'

// The font forgets what came before at an empty line, except in a fence, and before a list item, which may continue
// a list from further up. So look for fences, and for empty lines that text other than a list item follows.
const places = /(?:^|\n)[^\S\n]*```|\n(?=\n[ \u00a0]*(?!(?:[-*+]|\d+[.)])(?:[\s\u258d]|$))\S)/g

// Where the pieces of md start. `was` is an earlier version, { md, starts }: only what changed since is read again,
// and `kept` pieces at the front and `same` at the end are still the ones it had.
export function cut(md, size, was) {
  const starts = was?.starts ?? [], shift = was ? md.length - was.md.length : 0
  const holds = i => md.startsWith(was.md.slice(starts[i], starts[i + 1]), starts[i])
  let kept = 0, tail = starts.length
  while (kept < starts.length && holds(kept)) kept++
  while (tail && starts[tail - 1] + shift > 0 && md.startsWith(was.md.slice(starts[tail - 1], starts[tail]), starts[tail - 1] + shift)) tail--
  // Text after a place decides whether it is one, "1" or "1. ", so go back past the place before the change.
  kept = Math.max(0, kept - 2)
  tail = Math.max(tail, kept + 1)

  const found = [starts[kept] ?? 0]
  const first = kept ? 0 : md.search(/\S/)       // the font gives no space to the first block, also after empty lines
  let fenced = false
  places.lastIndex = found[0] && found[0] + 1
  for (let match; match = places.exec(md);) {
    const { 0: text, index } = match
    if (text !== '\n') fenced = !fenced
    else if (!fenced && index > first && index - found.at(-1) >= size) {
      while (starts[tail] + shift < index) tail++
      if (starts[tail] + shift === index) return { md, kept, same: starts.length - tail, starts: [...starts.slice(0, kept), ...found, ...starts.slice(tail).map(at => at + shift)] }
      found.push(index)
    }
  }
  return { md, kept, same: 0, starts: [...starts.slice(0, kept), ...found] }
}

// Smaller pieces cost more in elements than they save in shaping.
const least = 100

export function split(md, size = least) {
  const { starts } = cut(md, size)
  return starts.map((start, i) => md.slice(start, starts[i + 1]))
}

// A run that does not start with a line feed continues earlier text, so the font puts space above its first block.
export const shaped = (piece, index, webkit) => index ? '\u00a0' + flat(piece.slice(1), webkit) : flat(piece, webkit)

// Lazy pieces use content-visibility: the browser shapes a piece when it comes near the screen, and find in page, links
// and assistive technology still see all of them. Until then a piece has this height, a guess that is about 10% off:
// so many ems for each line, and more for long lines, which wrap unless they are in a table. It is never a multiple
// of .05 em, which tells it from a real height.
function guess(piece) {
  let lines = -1, long = 0
  for (const line of piece.replace(/\]\([^)\n]*\)/g, ']').split('\n')) {
    lines++
    if (line.length > 70 && line[0] !== '|') long += line.length
  }
  const height = Math.max(1.5, 1.4 * lines - 1.3).toFixed(1) + '25em'
  return `auto ${long ? `calc(${height} + ${(.74 * long).toFixed()}em * 1em / 100cqw)` : height}`
}

const lines = md => md.includes('\r') ? md.replace(/\r\n?/g, '\n') : md

// The pieces as HTML, for a server or a build. They look right without any script, and render() takes them over.
// All browsers draw the text for WebKit alike, so it is the default: a server does not know who asks.
export const html = (md, { webkit = true, lazy = true } = {}) => split(lines(md)).map((piece, i) =>
  `<div${lazy ? ` style="content-visibility:auto;contain-intrinsic-height:${guess(piece)}"` : ''}>${
    shaped(piece, i, webkit).replace(/[&<>]/g, c => `&#${c.charCodeAt()};`)}</div>`).join('')

const known = new WeakMap()       // what each element shows

// Without md, takes over pieces from html() as they are, to align them.
export function render(el, md, options) {
  if (md === undefined) return [...el.children].forEach(watch)
  const { webkit = isWebKit(), lazy = true } = typeof options === 'object' ? options : { webkit: options }
  let was = known.get(el)
  if (was && (was.webkit !== webkit || was.lazy !== lazy || was.nodes[0].parentNode !== el || was.nodes.at(-1) !== el.lastChild)) was = undefined
  const old = was?.nodes ?? [...el.children]
  if (el.childNodes.length !== old.length) el.replaceChildren(...old)

  md = lines(md)
  const { starts, kept, same } = cut(md, least, was)
  const end = old.length - same, after = old[end] ?? null, nodes = []
  for (let i = kept; i < starts.length - same; i++) {
    const piece = md.slice(starts[i], starts[i + 1]), there = i < end
    const node = there ? old[i] : el.insertBefore(document.createElement('div'), after)
    nodes.push(node)
    if (!there || !was) watch(node)
    if (was && there && was.md.slice(was.starts[i], was.starts[i + 1]) === piece) continue
    // Without a known version these may be pieces from html(), with the text for either kind of browser.
    if (was || !there || ![true, false].some(kind => node.textContent === shaped(piece, i, kind))) node.textContent = shaped(piece, i, webkit)
    if (!there || !was) node.style.contentVisibility = lazy ? 'auto' : ''
    node.style.containIntrinsicHeight = lazy ? guess(piece) : ''
  }
  for (const node of old.slice(Math.max(kept, starts.length - same), end)) {
    sizes.unobserve(node)
    screen?.unobserve(node)
    node.remove()
  }
  nodes.unshift(...old.slice(0, kept))
  nodes.push(...old.slice(end))
  // Text that grows is shaped at once, so that a script which scrolls to the end finds it where it will be.
  if (lazy && was && (was.nodes.at(-1) !== nodes.at(-1) || !same)) {
    was.nodes.at(-1).style.contentVisibility = 'auto'
    nodes.at(-1).style.contentVisibility = ''
  }
  known.set(el, { md, starts, nodes, webkit, lazy })
  drawn.add(el)
}

// Browsers round the height of every piece, and start its text on a whole pixel. One text node has neither.
// All heights in the font are multiples of .05 em, so the exact place is known: move each piece there, by less than a pixel.
// Below a guess it is not known. Those pieces have to stay untouched, because Chrome does not hold a piece in place
// for the reader, when something above it changes height, if a script has moved it before.
function place(el) {
  const step = parseFloat(getComputedStyle(el).fontSize) / 20
  let steps = 0, top = 0
  for (const piece of el.children) {
    const y = steps * step, pixel = Math.floor(y + .001), more = Math.round(piece.height / step)
    if (!(Math.abs(more * step - piece.height) < .02)) return      // a guess, or another font
    const place = steps ? `${(pixel - top).toFixed(4)}px 0 ${(y - pixel).toFixed(4)}px` : ''
    if (piece.place !== place) {
      piece.place = place
      piece.style.top = place.split(' ')[0]
      piece.style.translate = place.slice(place.indexOf(' ') + 1)
    }
    steps += more
    top += piece.height
  }
}

// Runs after layout and before paint, when pieces are new or changed height, also through the width or the font.
let sizes, screen
const drawn = new WeakSet()
function watch(node) {
  if (typeof ResizeObserver === 'undefined') return       // a test without a browser
  sizes ??= new ResizeObserver(entries => {
    const els = new Set()
    for (const { target, contentRect: { height } } of entries) {
      if (!height) continue       // hidden
      target.height = height
      els.add(target.parentNode)
    }
    for (const el of els) {
      if (drawn.delete(el)) place(el)
      else setTimeout(place, 0, el)       // now, it could bring more pieces on the screen, which browsers report as an error
    }
    if (!isWebKit()) return
    screen ??= new IntersectionObserver(reach, { rootMargin: '1000px', scrollMargin: '1000px' })
    setTimeout(() => entries.forEach(({ target }) => target.isConnected && screen.observe(target)))      // after the first paint
  })
  sizes.observe(node)
}

// Other browsers draw a lazy piece well before it is on the screen, and when its real height differs from the guess, hold
// what the reader sees in place. WebKit does neither.
function reach(entries) {
  for (const { target, isIntersecting, boundingClientRect: { height } } of entries) {
    const { style } = target
    if (!style.contentVisibility) continue
    style.contentVisibility = isIntersecting ? 'visible' : 'auto'
    const more = target.getBoundingClientRect().height - height
    if (!isIntersecting || !more) continue
    let scroller = target.parentElement
    while (scroller && !(scroller.scrollTop && /auto|scroll/.test(getComputedStyle(scroller).overflowY))) scroller = scroller.parentElement
    const edge = scroller && scroller !== document.scrollingElement ? scroller.getBoundingClientRect().top : 0
    if (target.getBoundingClientRect().top >= edge) continue
    target.parentElement.style.overflowAnchor = 'none'       // should WebKit learn it, once is enough
    ;(scroller ?? document.scrollingElement).scrollTop += more
  }
}

// The same at once, for a script that needs exact positions right after render().
export function align(el) {
  for (const piece of el.children) piece.height = piece.getBoundingClientRect().height
  place(el)
}
