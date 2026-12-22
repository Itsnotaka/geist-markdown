// Time from new text to finished layout, for the font and for a parser that builds DOM.
import { marked } from 'marked'
import { flat } from './flat.js'

export async function bench() {
  const source = document.getElementById('source').value + '\n\n'
  const box = document.createElement('div')
  box.className = 'markdown-box'
  box.style.cssText = 'position: absolute; top: 0; width: 640px; visibility: hidden'
  box.innerHTML = '<div></div>'
  document.body.append(box)
  const el = box.firstChild

  const subjects = {
    'Geist Markdown': md => { el.className = 'markdown'; el.textContent = flat(md) },
    'marked + DOM': md => { el.className = ''; el.innerHTML = marked.parse(md) },
    'Plain text': md => { el.className = ''; el.style.whiteSpace = 'pre-wrap'; el.textContent = md },
  }
  const median = list => list.sort((a, b) => a - b)[list.length >> 1]

  const results = []
  for (const size of [1000, 5000, 10000, 50000]) {
    const md = source.repeat(Math.ceil(size / source.length)).slice(0, size)
    const times = Object.fromEntries(Object.keys(subjects).map(name => [name, []]))
    for (let run = 0; run < 11; run++) {
      for (const [name, render] of Object.entries(subjects)) {
        el.textContent = ''
        el.style.whiteSpace = ''
        el.offsetHeight
        const start = performance.now()
        render(md + run)      // new text each time, so nothing comes from the shaping cache
        el.offsetHeight
        if (run) times[name].push(performance.now() - start)      // the first run warms up
      }
      await new Promise(requestAnimationFrame)
    }
    results.push({ characters: size, ...Object.fromEntries(Object.entries(times).map(([name, list]) => [name, +median(list).toFixed(1)])) })
    const cells = (tag, list) => `<tr>${list.map(c => `<${tag}>${c}</${tag}>`).join('')}</tr>`
    document.getElementById('results').innerHTML = `<p>Milliseconds from new text to layout, median of 10</p><table>${cells('th', Object.keys(results[0]))}${results.map(r => cells('td', Object.values(r))).join('')}</table>`
  }
  box.remove()
}
