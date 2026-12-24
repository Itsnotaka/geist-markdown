// Builds bench/out: one production build for each app and contender, so a page can only download its own contender,
// and the page that times the work. Each build finds its contender under the same three names:
//   contender      app/bench/contenders/<id>.js
//   contender.css  the stylesheet it needs next to the shared one
//   view           the component that shows a document in React
import { execFile } from 'node:child_process'
import { copyFile, cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import react from '@vitejs/plugin-react'
import { build as vite } from 'vite'
import { contenders } from '../app/bench/contenders.js'
import { corpus } from '../app/bench/corpus.js'
import { pages, sizes } from './pages.js'

const bench = dirname(fileURLToPath(import.meta.url)), root = dirname(bench)
export const out = join(bench, 'out')
export const apps = ['html', 'vite', 'react', 'next']

const { resolve } = createRequire(import.meta.url)
const stylesheets = { font: resolve('geist-markdown/style.css'), highlightjs: resolve('highlight.js/styles/github.min.css') }
const stylesheet = id => stylesheets[id] ?? join(bench, 'empty.css')
const source = id => join(root, 'app/bench/contenders', `${id}.js`)
const view = id => id === 'font' ? 'font.jsx' : 'prose.jsx'
const font = resolve('geist-markdown/geist-markdown.woff2')

// what goes around the document
const box = ({ id, className }, layout = '') => id === 'font'
  ? ['<div class="markdown-box"><div id="document" class="markdown">', '</div></div>']
  : [`<div id="document" class="${`${className} ${layout}`.trim()}">`, '</div>']
const preload = url => `<link rel="preload" href="${url}" as="font" type="font/woff2" crossorigin>`

const builds = {
  // No bundler: a page, a stylesheet and, for the font, the font.
  async html(contender, to) {
    const { create } = await import(source(contender.id))
    await mkdir(to, { recursive: true })
    const styles = [join(bench, 'style.css'), join(root, 'app/bench/prose.css'), stylesheet(contender.id)]
    await writeFile(join(to, 'style.css'), (await Promise.all(styles.map(file => readFile(file, 'utf8')))).join('\n'))
    if (contender.id === 'font') await copyFile(font, join(to, 'geist-markdown.woff2'))
    for (const { size, layout, name } of pages) {
      const { html } = await create({ lazy: layout === 'lazy' })
      await writeFile(join(to, `${name}.html`), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>${contender.name}</title>
<link rel="icon" href="data:,">
<link rel="stylesheet" href="style.css">${contender.id === 'font' ? `\n${preload('geist-markdown.woff2')}` : ''}
</head>
<body>
<main>${box(contender, layout).join(html(corpus(size)))}</main>
</body>
</html>
`)
    }
  },
  vite: (contender, to) => spa('vite', contender, to),
  react: (contender, to) => spa('react', contender, to),
  async next(contender, to) {
    const project = join(bench, 'next')
    await promisify(execFile)(process.execPath, [resolve('next/dist/bin/next'), 'build', project], {
      cwd: project,
      env: { ...process.env, NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', BENCH_ID: contender.id, BENCH_NAME: contender.name, BENCH_VIEW: view(contender.id) },
    }).catch(error => { throw Error(`next, ${contender.id}: ${error.stdout}${error.stderr}`) })
    await cp(join(project, 'out'), to, { recursive: true })
  },
}

async function spa(app, contender, to) {
  const [open, close] = box(contender)
  await vite({
    root: join(bench, app),
    base: `/${app}/${contender.id}/`,
    logLevel: 'warn',
    configFile: false,
    build: { outDir: to, emptyOutDir: true, chunkSizeWarningLimit: 1000 },
    resolve: {
      alias: {
        'contender.css': stylesheet(contender.id),
        contender: source(contender.id),
        view: join(bench, 'react', view(contender.id)),
      },
    },
    plugins: [react(), {
      name: 'page',
      transformIndexHtml: {
        order: 'post',
        handler(page, { bundle }) {
          // everything the page is sure to need, found with the page and not one round trip later: the font, and
          // the chunk that Pierre's core imports when it creates a highlighter
          const links = Object.values(bundle).flatMap(({ fileName, type, isEntry }) => {
            const url = `/${app}/${contender.id}/${fileName}`
            return fileName.endsWith('.woff2') ? preload(url)
              : type === 'chunk' && !isEntry ? `<link rel="modulepreload" href="${url}" crossorigin>` : []
          })
          return page.replace('%NAME%', contender.name).replace('%OPEN%', open).replace('%CLOSE%', close)
            .replace('<!--head-->', links.join('\n'))
        },
      },
    }],
  })
  const page = await readFile(join(to, 'index.html'), 'utf8')
  for (const { size, layout, name } of pages) await writeFile(join(to, `${name}.html`), page.replaceAll('%SIZE%', size).replaceAll('%LAYOUT%', layout))
  await rm(join(to, 'index.html'))
}

export async function build(wanted = apps, log = () => {}) {
  await rm(out, { recursive: true, force: true })
  await mkdir(out, { recursive: true })
  for (const size of sizes) await writeFile(join(out, `${size}.md`), corpus(size))
  for (const app of wanted) {
    for (const contender of contenders) {
      await builds[app](contender, join(out, app, contender.id))
      log(`${app}, ${contender.name}`)
    }
  }
  await vite({ root: join(bench, 'work'), base: '/work/', configFile: false, logLevel: 'warn', build: { outDir: join(out, 'work'), emptyOutDir: true }, plugins: [react()] })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await build(apps, console.log)
