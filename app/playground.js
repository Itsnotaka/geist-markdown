import { flat, isWebKit } from './flat.js'
import { align, render } from './render.js'

const $ = id => document.getElementById(id)
const measure = start => {
  const height = $('out').offsetHeight
  $('stats').textContent = `${$('source').value.length} characters, ${height} px, ${(performance.now() - start).toFixed(0)} ms`
}
// Font off and Inspect show the document as one text node. Otherwise only the pieces that changed are updated.
const update = md => {
  const start = performance.now()
  if ($('off').checked || document.body.classList.contains('inspecting')) $('out').textContent = flat(md, isWebKit())
  else render($('out'), md, isWebKit())
  measure(start)
}
const text = () => $('source').value.trimEnd()
let frame
const show = () => {
  cancelAnimationFrame(frame)
  update(text())
}
$('source').oninput = show
$('stream').onclick = () => {
  const md = text(), start = performance.now()
  cancelAnimationFrame(frame)
  const next = now => {
    const end = Math.max(0, Math.round((now - start) / 7))      // characters by time, so a slow device drops frames, not speed
    if (end < md.length) frame = requestAnimationFrame(next)
    update(md.slice(0, end) + (end < md.length ? '\u258d' : ''))
  }
  next(start)
}
let width
new ResizeObserver(([{ contentRect }]) => {
  if (width !== (width = contentRect.width)) align($('out'))
}).observe($('out'))
$('theme').onchange = e => $('out').dataset.theme = e.target.value
$('inspect').onclick = async () => {
  $('inspect').ariaExpanded = document.body.classList.toggle('inspecting')
  show()
  await import('./inspector.js')
}
$('bench').onclick = async () => {
  $('bench').disabled = true
  await (await import('./bench.js')).bench()
  $('bench').disabled = false
}
$('live').onchange = e => $('source').classList.toggle('live', e.target.checked)
$('off').onchange = e => {
  $('out').classList.toggle('off', e.target.checked)
  show()
}
