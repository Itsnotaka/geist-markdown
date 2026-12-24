// What the charts need of public/benchmark.json, which `pnpm bench` writes. Runs at build time only.
import report from '../public/benchmark.json'

type Times = Record<string, number>
export type Recorded = {
  load: Record<string, Record<string, { ms: number, js: number, total: number }>>
  work: Record<string, Times>
}

export const recorded: Recorded = { load: {}, work: {} }
for (const { app, size, layout, condition, contender, done, bytes } of report.load) {
  const group = recorded.load[[app, size, layout, condition].join()] ??= {}
  group[contender] = { ms: done.median, js: bytes.js, total: Object.values(bytes).reduce((a, b) => a + b, 0) }
}
for (const { browser, size, layout, kind, contender, median } of report.work) {
  if (contender === 'marked' || size !== 5000 && size !== 50000) continue
  const group = recorded.work[[browser, size, layout, kind].join()] ??= {}
  group[contender] = median
}

export const about = {
  date: new Date(report.date).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }),
  machine: `${report.machine.cpu}, ${report.machine.os}`,
  browsers: `Chrome ${report.browsers.chromium}, Firefox ${report.browsers.firefox}, WebKit ${report.browsers.webkit}`,
  versions: `marked ${report.packages.marked}, Pierre Highlights ${report.packages['@pierre/highlights']}, highlight.js ${report.packages['highlight.js']}, Shiki ${report.packages.shiki}`,
}
