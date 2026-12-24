// node bench/run.mjs [--only load|work|react] [--browser chromium|firefox|webkit] [--samples 10] [--quick] [--shell] [--out file]
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import os from 'node:os'
import { parseArgs } from 'node:util'
import * as playwright from 'playwright'
import { build, out } from './build.mjs'
import { conditions, load } from './load.mjs'
import { serve } from './serve.mjs'
import { print } from './table.mjs'
import { close } from './watch.mjs'
import { work } from './work.mjs'

const { values: flags } = parseArgs({
  options: {
    only: { type: 'string' }, browser: { type: 'string' }, samples: { type: 'string' },
    quick: { type: 'boolean', default: false }, shell: { type: 'boolean', default: false }, out: { type: 'string', default: new URL('../public/benchmark.json', import.meta.url).pathname },
  },
})
const parts = ['load', 'work', 'react'], browsers = ['chromium', 'firefox', 'webkit']
if (flags.only && !parts.includes(flags.only)) throw Error(`--only ${parts.join('|')}`)
if (flags.browser && !browsers.includes(flags.browser)) throw Error(`--browser ${browsers.join('|')}`)
const wanted = part => !flags.only || flags.only === part
const rounds = +(flags.samples ?? (flags.quick ? 3 : 10))
if (!(rounds >= 1)) throw Error('--samples takes a number')

const run = (command, ...args) => { try { return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch { return null } }
const require = createRequire(import.meta.url)
const packages = ['marked', 'highlight.js', 'shiki', '@pierre/highlights', 'react', 'next', 'vite', 'playwright']
const font = await readFile(require.resolve('geist-markdown/geist-markdown.woff2'))
const machine = () => ({ load: os.loadavg().map(n => +n.toFixed(2)), power: run('pmset', '-g', 'batt')?.match(/'(.+)'/)?.[1] ?? null })

const report = {
  date: new Date().toISOString(),
  quick: flags.quick,
  machine: {
    model: run('sysctl', '-n', 'hw.model'), cpu: os.cpus()[0].model, cores: os.cpus().length, memory: `${os.totalmem() / 2 ** 30} GB`,
    os: run('sw_vers', '-productVersion') ? `macOS ${run('sw_vers', '-productVersion')}` : `${os.type()} ${os.release()}`, node: process.version,
    before: machine(),
  },
  browsers: {},
  shell: flags.shell,
  packages: Object.fromEntries(await Promise.all(packages.map(async name => [name, JSON.parse(await readFile(new URL(`../node_modules/${name}/package.json`, import.meta.url))).version]))),
  commit: run('git', 'rev-parse', 'HEAD'),
  uncommitted: run('git', 'status', '--porcelain', '--', 'app/bench', 'bench', 'package') !== '',
  font: { bytes: font.length, sha256: createHash('sha256').update(font).digest('hex') },
  sampling: {
    load: { samples: rounds, warmup: 1, order: 'rotating', context: 'new for each sample', browser: 'new for each round' },
    work: { minimum: flags.quick ? 5 : 20, order: 'rotating', text: 'new for each sample', chunk: 20, chunksNearEnd: 50 },
  },
  conditions: { viewport: '1280 × 800 at 2x', column: 640, server: 'localhost, HTTP/1.1, brotli, no caching', load: conditions },
}

// Chrome itself, not the headless shell that Playwright takes by default. --shell takes that, for a machine
// where something ends Chrome after a while. It is a little slower to the screen. Firefox may draw frames as fast as it can, which
// only shortens the wait between samples.
const launch = name => async () => {
  const browser = await playwright[name].launch({
    ...name === 'chromium' && !flags.shell && { channel: 'chromium' },
    ...name === 'firefox' && { firefoxUserPrefs: { 'layout.frame_rate': 0 } },
  })
  report.browsers[name] = browser.version()
  await (await browser.newContext()).newPage()       // Chrome quits when its last page closes
  return browser
}
const started = Date.now()
const progress = text => console.log(`${String(Math.round((Date.now() - started) / 1000)).padStart(5)} s  ${text}`)

console.log('Building')
await build(wanted('load') ? undefined : [])
const server = await serve(out)
try {
  for (const name of browsers) {
    if (flags.browser && flags.browser !== name) continue
    if (wanted('load') && name === 'chromium') {
      report.load = await load(launch(name), server.url, { rounds }, progress)
    }
    for (const part of ['work', 'react']) {
      if (!wanted(part)) continue
      const browser = await launch(name)()
      try {
        report[part] = [...report[part] ?? [], ...await work(browser, server.url, { react: part === 'react', quick: flags.quick }, progress)]
      } finally {
        await close(browser)
      }
    }
  }
} finally {
  server.close()
}
report.machine.after = machine()

print(report)
// a line for each row, so that two runs can be compared
const rows = parts.filter(part => report[part]).map(part => `"${part}": [\n${report[part].map(row => JSON.stringify(row)).join(',\n')}\n]`)
const { load: _, work: __, react: ___, ...about } = report
await writeFile(flags.out, `${JSON.stringify(about, null, 1).slice(0, -2)},\n${rows.join(',\n')}\n}\n`)
console.log(`\n${flags.out}`)
