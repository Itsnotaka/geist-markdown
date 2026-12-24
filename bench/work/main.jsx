// WORK and REACT, for run.mjs: window.work() times all contenders in this page, window.show() shows one to look at.
import { useState } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { contenders, plain } from '../../app/bench/contenders.js'
import { createStage, place, plainly, ready, work } from '../../app/bench/work.js'
import { Document as Font } from '../react/font.jsx'
import { Document as Prose } from '../react/prose.jsx'
import 'geist-markdown/style.css'
import '../style.css'

const stage = createStage()

// The same as plainly(), for the components of the React app: update() is a new state.
const inReact = async ({ id, load }, stage, lazy) => {
  const Document = id === 'font' ? Font : Prose, contender = id === 'font' ? undefined : await (await load()).create()
  return {
    id,
    mount(md, end) {
      const box = place(stage, end), root = createRoot(box)
      let set
      function App() {
        const [text, setText] = useState(md)
        set = setText
        return <Document contender={contender} md={text} lazy={lazy} />
      }
      flushSync(() => root.render(<App />))
      return {
        el: box.querySelector('.markdown, .prose'),
        update: md => flushSync(() => set(md)),
        remove() {
          root.unmount()
          box.remove()
        },
      }
    },
  }
}

window.work = async ({ react, ...options }) => {
  const subjects = await Promise.all((react ? contenders : [...contenders, plain]).map(contender => (react ? inReact : plainly)(contender, stage, options.lazy)))
  await ready(subjects[0])
  const results = await work(subjects, options, window.step)
  return results.map((result, i) => ({ contender: subjects[i].id, ...result }))
}

let shown
window.show = async ({ id, md, react, lazy }) => {
  const subject = await (react ? inReact : plainly)([...contenders, plain].find(contender => contender.id === id), stage, lazy)
  await ready(subject)
  shown?.remove()
  shown = subject.mount(md.slice(0, md.length / 2))
  shown.update(md)
  for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame)
}
