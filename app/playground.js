import { flat } from './flat.js'

const $ = id => document.getElementById(id)
const render = () => {
  const start = performance.now()
  $('out').textContent = flat($('source').value.trimEnd())
  const height = $('out').offsetHeight
  $('stats').textContent = `${$('source').value.length} characters, ${height} px, ${(performance.now() - start).toFixed(0)} ms`
}
$('inspect').onclick = async () => {
  document.body.classList.toggle('inspecting')
  await import('./inspector.js')
}
$('bench').onclick = async () => (await import('./bench.js')).bench()
$('live').onchange = e => $('source').classList.toggle('live', e.target.checked)
$('off').onchange = e => $('out').classList.toggle('off', e.target.checked)
$('source').oninput = render
document.fonts.load('16px "Geist Markdown"').then(render)
