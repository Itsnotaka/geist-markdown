// The work in one page: from new text to finished layout, for a new document, an edited word and streamed text.
// bench/run.mjs records it in three browsers, and live.js runs it for a visitor.
import 'highlight.js/styles/github.min.css'
import './prose.css'
import { blockwise } from './blocks.js'
import { corpus, places } from './corpus.js'
import { measure, summary } from './measure.js'

const frame = () => new Promise(requestAnimationFrame)

// Text the page has not seen, so that no cache answers: another plan number for every document, another word for every edit.
let count = 0
const fresh = size => corpus(size, ++count)

// A column on the screen, because browsers skip lazy blocks anywhere else.
export function createStage(style = '') {
  const stage = document.createElement('div')
  stage.style.cssText = `position: fixed; top: 0; left: 0; width: 640px; height: 100vh; overflow: hidden; ${style}`
  document.body.append(stage)
  return stage
}

// Where a document goes. With `end`, its end stays on screen while it grows, as in a chat, without a script that scrolls.
export function place(stage, end) {
  const box = document.createElement('div')
  box.style.cssText = `position: absolute; left: 0; width: 100%; ${end ? 'bottom: 0' : 'top: 0'}`
  stage.append(box)
  return box
}

// A contender without a framework, as mount(md, end) => { el, first(md), update(md), remove() }.
export async function plainly({ id, className, load }, stage, lazy) {
  const font = id === 'font', made = await (await load()).create({ lazy }), contender = font ? made : blockwise(made)
  return {
    id,
    mount(md, end) {
      const box = place(stage, end), el = document.createElement('div')
      if (font) box.className = 'markdown-box'
      el.className = `${className} ${lazy ? 'lazy' : 'complete'}`
      box.append(el)
      if (md !== undefined) contender.mount(el, md)
      return { el, first: md => contender.mount(el, md), update: md => contender.update(el, md), remove: () => box.remove() }
    },
  }
}

// Runs `change` at the start of a frame, and stops the clock when that frame has its layout and is about to be painted.
// offsetHeight forces the layout. The new ResizeObserver is called after all others, and after the browser has laid out
// the lazy blocks that turned out to be on screen, so corrections that a contender makes in its own observer count too.
const time = (el, change) => new Promise((done, fail) => requestAnimationFrame(() => {
  try {
    const start = performance.now()
    change()
    el.offsetHeight
    new ResizeObserver((_, observer) => {
      observer.disconnect()
      el.offsetHeight
      done(performance.now() - start)
    }).observe(el)
  } catch (error) {
    fail(error)       // thrown in a frame, it would only leave the promise open
  }
}))

const kinds = {
  mount: ({ mount }, { size }) => async () => {
    const md = fresh(size), { el, first, remove } = mount()
    await frame()
    const ms = await time(el, () => first(md))
    remove()
    return ms
  },
  edit: ({ mount }, { size, lazy, minimum }) => async i => {
    const md = fresh(size), { el, update, remove } = mount(`${md} `)
    await frame()
    update(md)        // so that the edit is not the first update, which may have something to set up
    await frame()
    // In a lazy document the words go where the reader is, on the first screen: elsewhere there is no layout to time.
    const at = places(lazy ? md.slice(0, 1000) : md, minimum)[i % minimum]
    const ms = await time(el, () => update(`${md.slice(0, at)}word${++count} ${md.slice(at)}`))
    remove()
    return ms
  },
}

// A document that arrives 20 characters at a time, a frame for each. The font gets the caret its package asks for.
const token = 20
async function stream({ id, mount }, { size, whole, last }, step) {
  const md = fresh(size), from = whole ? 0 : Math.max(0, md.length - token * last), caret = id === 'font' ? '\u258d' : '', chunks = []
  const { el, update, remove } = mount(md.slice(0, from) + caret, true)
  await frame()
  for (let to = from + token; to < md.length + token; to += token) {
    chunks.push(await time(el, () => update(md.slice(0, to) + caret)))
    if (chunks.length % 50 === 0) step(id)
  }
  remove()
  return { total: chunks.reduce((a, b) => a + b, 0), chunks: chunks.slice(-last) }
}

// Only text on the screen fetches a font.
export async function ready({ mount }) {
  const { remove } = mount(fresh(1000))
  await frame()
  await frame()
  await document.fonts.ready
  await frame()
  remove()
}

// kind: mount, edit or stream. Returns { median, p95, samples } for each subject; for streams of one piece, near the end,
// and with `whole` also the total from the first character on. step(id) is called after everything that takes time.
export async function work(subjects, { kind, warmup = 20, budget = 0, minimum, runs, ...options }, step = () => {}) {
  if (kind !== 'stream') {
    const cases = subjects.map(subject => {
      const run = kinds[kind](subject, { ...options, minimum })
      return async i => {
        step(subject.id)
        return run(i)
      }
    })
    return measure(cases, { warmup, budget, minimum })
  }
  const results = subjects.map(() => [])
  for (const subject of subjects) await stream(subject, { ...options, size: Math.min(options.size, 1000), whole: false }, step)      // warms up
  for (let run = 0; run < runs; run++) {
    for (let i = 0; i < subjects.length; i++) {
      const turn = (run + i) % subjects.length
      step(subjects[turn].id)
      results[turn].push(await stream(subjects[turn], options, step))
    }
  }
  return results.map(streams => ({
    ...summary(streams.flatMap(({ chunks }) => chunks)),
    ...options.whole && { total: summary(streams.map(({ total }) => total)) },
  }))
}
