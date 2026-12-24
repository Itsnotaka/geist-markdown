// LOAD: from navigation to the finished document, in Chromium, with a new browser context for each sample.
import { join } from 'node:path'
import { contenders } from '../app/bench/contenders.js'
import { corpus } from '../app/bench/corpus.js'
import { summary } from '../app/bench/measure.js'
import { apps, out } from './build.mjs'
import { check } from './check.mjs'
import { pages } from './pages.js'
import { close, limit, watch } from './watch.mjs'

// "Slow" is what DevTools calls a mid-tier phone and Fast 4G, with its numbers.
export const conditions = {
  fast: { cpu: 1 },
  slow: { cpu: 4, network: { offline: false, latency: 165, downloadThroughput: 9e6 / 8 * .9, uploadThroughput: 1.5e6 / 8 * .9 } },
}

const words = text => text.replace(/[^a-z0-9]/gi, '')

// Runs in every page before anything else, so nothing in the pages has to cooperate. Each frame, before it is painted, it asks
// two things. Is there text of the document that can be read, so not waiting for a web font? And is the end of the document
// there too? For each it adds a dot to that very frame, and Element Timing tells when the frame reached the screen, so
// painting and rasterizing are included. The browser's own first contentful paint counts text that is still invisible because
// its font has not loaded, which would make the font look faster than it is.
function observe(tail) {
  const dot = name => {
    const el = document.createElement('i')
    el.setAttribute('elementtiming', name)
    el.style.cssText = 'position: fixed; top: 0; left: 0; font: 10px system-ui'
    el.textContent = '.'
    document.documentElement.append(el)
  }
  let first = false
  const frame = () => {
    const el = document.querySelector('.markdown, .prose'), text = el?.textContent.slice(-400).replace(/[^a-z0-9]/gi, '')
    const family = text && getComputedStyle(el).fontFamily
    if (text && [...document.fonts].every(face => face.status === 'loaded' || !family.includes(face.family.replaceAll('"', '')))) {
      if (!first) dot('first')
      first = true
      if (text.endsWith(tail)) return dot('done')
    }
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
  window.times = new Promise(done => {
    const times = {}
    new PerformanceObserver(list => {
      for (const { identifier, renderTime } of list.getEntries()) times[identifier] = renderTime
      if (times.done) done(times)
    }).observe({ type: 'element', buffered: true })
  })
}

// What the main thread did, by the names DevTools gives it. Time inside a nested event counts for that event only.
const kinds = [
  ['style', /^(UpdateLayoutTree|ParseAuthorStyleSheet)$/],
  ['layout', /^Layout$/],
  ['paint', /^(PrePaint|Paint|Layerize|Commit|UpdateLayer|CompositeLayers)$/],
  ['parse', /^(ParseHTML|HTMLDocumentParser)/],
  ['script', /^(v8|V8|EvaluateScript|FunctionCall|RunMicrotasks|FireAnimationFrame|TimerFire|EventDispatch|MinorGC|MajorGC|LocalWindowProxy)/],
]
function mainThread(trace, url) {
  const { pid, tid } = trace.find(e => e.name === 'ParseHTML' && e.args.beginData?.url === url)
  const events = trace.filter(e => e.ph === 'X' && e.pid === pid && e.tid === tid && e.tdur !== undefined)
    .sort((a, b) => a.ts - b.ts || b.dur - a.dur)
  const spent = { script: 0, style: 0, layout: 0, paint: 0, parse: 0, other: 0 }, open = []
  for (const event of events) {
    while (open.length && open.at(-1).ts + open.at(-1).dur <= event.ts) open.pop()
    const outer = open.at(-1)
    event.kind = kinds.find(([, names]) => names.test(event.name))?.[0] ?? outer?.kind ?? 'other'
    spent[event.kind] += event.tdur / 1000
    if (outer) spent[outer.kind] -= event.tdur / 1000
    open.push(event)
  }
  return spent
}

const files = { Document: 'html', Script: 'js', Stylesheet: 'css', Font: 'font' }

async function sample(browser, url, md, { cpu, network }, inspect) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 })
  try {
    const page = await context.newPage(), { call } = await watch(page)
    const cdp = await context.newCDPSession(page)
    await cdp.send('Performance.enable')
    await cdp.send('Network.enable')
    if (network) await cdp.send('Network.emulateNetworkConditions', network)
    if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu })
    const bytes = { html: 0, js: 0, css: 0, font: 0, other: 0 }, types = new Map()
    cdp.on('Network.responseReceived', ({ requestId, type }) => types.set(requestId, files[type] ?? 'other'))
    cdp.on('Network.loadingFinished', ({ requestId, encodedDataLength }) => { bytes[types.get(requestId) ?? 'other'] += encodedDataLength })
    await page.addInitScript(observe, words(md).slice(-20))

    await browser.startTracing(page, { categories: ['-*', 'devtools.timeline', 'disabled-by-default-devtools.timeline', 'v8', 'v8.execute', 'blink'] })
    await call('opening', page.goto(url))
    const times = await call('waiting for the document', page.evaluate(async () => {
      const times = await window.times
      // what comes after the document, such as hydration, is also main-thread time
      for (let i = 0; i < 2; i++) await new Promise(requestIdleCallback)
      return { ...times, fcp: performance.getEntriesByName('first-contentful-paint')[0].startTime }
    }))
    const trace = JSON.parse(await browser.stopTracing()).traceEvents
    const nodes = await page.evaluate(() => {
      const walk = document.createTreeWalker(document)
      let count = 1
      while (walk.nextNode()) count++
      return count - 4      // the dots
    })
    await cdp.send('HeapProfiler.collectGarbage')
    const { metrics } = await cdp.send('Performance.getMetrics')
    const heap = metrics.find(metric => metric.name === 'JSHeapUsedSize').value
    if (inspect) await call('checking', inspect(page))
    return { ...times, main: mainThread(trace, url), bytes, nodes, heap }
  } finally {
    await close(context)
  }
}

const middle = (samples, pick) => summary(samples.map(pick)).median
const split = (samples, name, round) => Object.fromEntries(Object.keys(samples[0][name]).map(key => [key, round(middle(samples, s => s[name][key]))]))
const tenth = n => Math.round(n * 10) / 10
const timing = list => {
  const { median, p95, samples } = summary(list)
  return { median: tenth(median), p95: tenth(p95), samples, raw: list.map(tenth) }
}

// `launch` starts a browser. Every round has a new one, which loads one page before it counts: the first is always slow.
export async function load(launch, url, { rounds }, log) {
  const rows = []
  for (const [condition, limits] of Object.entries(conditions)) {
    for (const app of apps) {
      for (const { size, layout, name } of pages) {
        const md = corpus(size), all = contenders.map(() => [])
        const visit = (browser, { id }, inspect) => limit(sample(browser, `${url}/${app}/${id}/${name}.html`, md, limits, inspect), 'sample', 120)
          .catch(error => { throw Error(`${app}, ${id}, ${name}, ${condition}: ${error.message}`, { cause: error }) })
        for (let round = -1; round < rounds; round++) {
          const browser = await launch()
          try {
            if (round < 0) {
              for (const contender of contenders) await visit(browser, contender, page => check(page, contender, md, join(out, 'shots', `${app}-${contender.id}-${name}.png`)))
              continue
            }
            await visit(browser, contenders.at(round % contenders.length - 1))
            for (let i = 0; i < contenders.length; i++) {
              const turn = (round + i) % contenders.length
              all[turn].push(await visit(browser, contenders[turn]))
            }
          } finally {
            await close(browser)
          }
        }
        contenders.forEach(({ id }, i) => {
          const samples = all[i]
          rows.push({
            app, contender: id, size, layout, condition,
            first: timing(samples.map(s => s.first)),
            done: timing(samples.map(s => s.done)),
            fcp: tenth(middle(samples, s => s.fcp)),
            main: split(samples, 'main', tenth),
            bytes: split(samples, 'bytes', Math.round),
            nodes: middle(samples, s => s.nodes),
            heap: Math.round(middle(samples, s => s.heap)),
          })
        })
        log(`load, ${condition}, ${app}, ${name}`)
      }
    }
  }
  return rows
}
