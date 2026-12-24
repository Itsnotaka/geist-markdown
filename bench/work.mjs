// WORK and REACT: drives work/main.jsx in one browser.
import { join } from 'node:path'
import { contenders, plain } from '../app/bench/contenders.js'
import { corpus } from '../app/bench/corpus.js'
import { out } from './build.mjs'
import { check } from './check.mjs'
import { layouts } from './pages.js'
import { close, watch } from './watch.mjs'

const sizes = [1000, 5000, 10000, 50000]

export async function work(browser, url, { react, quick }, log) {
  const rows = [], name = browser.browserType().name(), part = react ? 'react' : 'work'
  // A new page for every group: no memory of the texts before, and none of their garbage.
  const visit = async (label, use) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 })
    try {
      const page = await context.newPage(), { steps, call } = await watch(page)
      await steps()
      await call(label, page.goto(`${url}/work/index.html`))
      if (!await page.evaluate(() => crossOriginIsolated)) throw Error(`${label}: the clock is not precise`)
      return await use(page, call)
    } finally {
      await close(context)
    }
  }

  await visit(`${part}, ${name}, checking`, async (page, call) => {
    for (const layout of layouts) {
      for (const contender of react ? contenders : [...contenders, plain]) {
        const md = corpus(5000), label = `${part}, ${name}, showing ${contender.id}, ${layout}`
        await call(label, page.evaluate(options => window.show(options), { id: contender.id, md, lazy: layout === 'lazy', react }))
        await call(label, check(page, contender, md, join(out, 'shots', `${part}-${name}-${contender.id}-${layout}.png`)))
      }
    }
  })
  log(`${part}, ${name}, all contenders draw the document`)

  for (const size of quick ? [5000, 50000] : sizes) {
    for (const kind of react ? ['edit', 'stream'] : ['mount', 'edit', 'stream']) {
      for (const layout of layouts) {
        const label = `${part}, ${name}, ${size}, ${kind}, ${layout}`, lazy = layout === 'lazy'
        const options = {
          kind, size, lazy, react, minimum: quick ? 5 : 20, budget: quick ? 0 : 50,
          // 50,000 characters are 2,500 frames, so the whole stream is timed once, and not at all if it has to be quick
          last: 50, whole: !lazy && !(quick && size > 10000), runs: quick || size > 10000 && !lazy ? 1 : 3,
        }
        const results = await visit(label, (page, call) => call(label, page.evaluate(options => window.work(options), options)))
        rows.push(...results.map(({ contender, ...times }) => tidy({ browser: name, contender, size, layout, kind, ...times })))
        log(label)
      }
    }
  }
  return rows
}

// Microseconds are below what the clocks resolve.
const tidy = row => Object.fromEntries(Object.entries(row).map(([key, value]) =>
  [key, typeof value === 'object' ? tidy(value) : key === 'median' || key === 'p95' ? Math.round(value * 100) / 100 : value]))
