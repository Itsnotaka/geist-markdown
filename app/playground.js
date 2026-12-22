import { flat, isWebKit } from './flat.js'

const $ = id => document.getElementById(id)
const measure = start => {
  const height = $('out').offsetHeight
  $('stats').textContent = `${$('source').value.length} characters, ${height} px, ${(performance.now() - start).toFixed(0)} ms`
}
$('source').oninput = () => {
  const start = performance.now()
  $('out').textContent = flat($('source').value.trimEnd(), isWebKit())
  measure(start)
}
$('inspect').onclick = async () => {
  $('inspect').ariaExpanded = document.body.classList.toggle('inspecting')
  await import('./inspector.js')
}
$('bench').onclick = async () => {
  $('bench').disabled = true
  await (await import('./bench.js')).bench()
  $('bench').disabled = false
}
$('live').onchange = e => $('source').classList.toggle('live', e.target.checked)
$('off').onchange = e => $('out').classList.toggle('off', e.target.checked)
