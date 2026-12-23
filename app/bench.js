// Time from new text to finished layout, for the font and for a parser that builds DOM.
// All new: an empty element gets the whole document. One edit: a word is typed somewhere in it.
import { marked } from 'marked'
import { flat, isWebKit } from './flat.js'
import { render } from './render.js'

const webkit = isWebKit()
const mark = (el, md) => { el.innerHTML = marked.parse(md) }
const subjects = [
  ['Font', 'markdown', (el, md) => { el.textContent = flat(md, webkit) }, (el, md) => render(el, md, webkit)],
  ['marked', '', mark, mark],
]
const median = list => list.sort((a, b) => a - b)[list.length >> 1]
const cells = (tag, list) => `<tr>${list.map(c => `<${tag}>${c}</${tag}>`).join('')}</tr>`

export async function bench(source = document.getElementById('source').value, results = document.getElementById('results')) {
  const box = document.createElement('div')
  box.className = 'markdown-box'
  box.style.cssText = 'position: absolute; top: 0; width: 640px; visibility: hidden'
  document.body.append(box)
  const time = (el, run) => {
    const start = performance.now()
    run()
    el.offsetHeight
    return performance.now() - start
  }

  const rows = []
  for (const size of [1000, 5000, 10000, 50000]) {
    const md = `${source.trimEnd()}\n\n`.repeat(Math.ceil(size / source.length)).slice(0, size)
    const spaces = [...md.matchAll(/[a-z] (?=[a-z])/g)].map(m => m.index + 2)
    const times = subjects.map(() => [[], []])
    for (let run = 0; run < 11; run++) {
      // a different word and place each time, so nothing comes from the browser's cache
      const at = spaces[Math.floor(spaces.length * (run + .5) / 11)]
      const edited = `${md.slice(0, at)}word${run} ${md.slice(at)}`
      subjects.forEach(([, name, all, edit], i) => {
        const el = document.createElement('div')
        el.className = name
        box.replaceChildren(el)
        el.offsetHeight
        const whole = time(el, () => all(el, md + run))
        edit(el, md)
        el.offsetHeight
        const one = time(el, () => edit(el, edited))
        if (run) times[i][0].push(whole), times[i][1].push(one)      // the first run warms up
      })
      await new Promise(requestAnimationFrame)
    }
    rows.push([size, ...[0, 1].flatMap(kind => times.map(t => median(t[kind]).toFixed(1)))])
    const titles = ['Characters', ...['All new', 'One edit'].flatMap(kind => subjects.map(([name]) => `${kind}: ${name}`))]
    results.innerHTML = `<table>${cells('th', titles)}${rows.map(r => cells('td', [r[0].toLocaleString('en'), ...r.slice(1)])).join('')}</table>`
  }
  box.remove()
}
