// Optional: updates long documents faster than one text node, with the same result.
// Shaping takes time in proportion to the text, so this cuts the text into pieces with an element each,
// and only touches the pieces that changed. The font still does all the parsing.
import { flat } from './flat.js'

// The font forgets what came before at an empty line, except in a fence, and before a list item, which may continue
// a list from further up. So look for fences, and for empty lines that text other than a list item follows.
const places = /(?:^|\n)[^\S\n]*```|\n(?=\n[ \u00a0]*(?!(?:[-*+]|\d+[.)])(?:[\s\u258d]|$))\S)/g

// Pieces much smaller than size cost more in elements than they save in shaping.
export function split(md, size = 400) {
  const pieces = []
  let start = 0, fenced = false
  const first = md.search(/\S/)       // the font gives no space to the first block, also after empty lines
  for (const { 0: found, index } of md.matchAll(places)) {
    if (found !== '\n') fenced = !fenced
    else if (!fenced && index > first && index - start >= size) {
      pieces.push(md.slice(start, index))
      start = index
    }
  }
  return [...pieces, md.slice(start)]
}

// A run that does not start with a line feed continues earlier text, so the font puts space above its first block.
export const shaped = (piece, index, webkit) => index ? '\u00a0' + flat(piece.slice(1), webkit) : flat(piece, webkit)

export function render(el, md, webkit) {
  const pieces = split(md), old = [...el.children]
  if (!old.length) el.textContent = ''
  let start = 0, end = 0
  while (start < old.length && old[start].md === pieces[start]) start++
  const most = Math.min(old.length, pieces.length) - Math.max(start, 1)      // the first piece is shaped differently
  while (end < most && old.at(-1 - end).md === pieces.at(-1 - end)) end++

  const changed = [], after = old[old.length - end] ?? null
  for (let i = start; i < pieces.length - end; i++) {
    const piece = i < old.length - end ? old[i] : el.insertBefore(document.createElement('div'), after)
    piece.md = pieces[i]
    piece.textContent = shaped(pieces[i], i, webkit)
    changed.push(piece)
  }
  for (const piece of old.slice(Math.max(start, pieces.length - end), old.length - end)) piece.remove()
  align(el, changed)
}

// Browsers round the height of every piece, and start its text on a whole pixel. One text node has neither.
// All heights in the font are multiples of .05 em, so the exact place is known: move each piece there, by less than a pixel.
// Call it again when the width changes.
export function align(el, changed = [...el.children]) {
  const step = parseFloat(getComputedStyle(el).fontSize) / 20
  for (const piece of changed) {
    piece.height = piece.getBoundingClientRect().height
    const steps = Math.round(piece.height / step)
    piece.steps = Math.abs(steps * step - piece.height) < .02 ? steps : piece.height / step      // the font may not have loaded yet
  }
  let steps = 0, top = 0
  for (const piece of el.children) {
    const y = steps * step, pixel = Math.floor(y + .001)
    let place = steps ? `position: relative; top: ${(pixel - top).toFixed(4)}px; transform: translateY(${(y - pixel).toFixed(4)}px);` : ''
    steps += piece.steps
    top += piece.height
    if (piece === el.lastChild) place += `margin-bottom: ${(steps * step - top).toFixed(4)}px`
    if (piece.place !== place) piece.style.cssText = piece.place = place
  }
}
