import { join } from 'node:path'

const { BENCH_ID: id, BENCH_VIEW: view } = process.env
const styles = { font: 'geist-markdown/style.css', highlightjs: 'highlight.js/styles/github.min.css' }

export default {
  output: 'export',
  basePath: `/next/${id}`,
  turbopack: {
    root: join(import.meta.dirname, '../..'),
    resolveAlias: {
      contender: `../../app/bench/contenders/${id}.js`,
      'contender.css': styles[id] ?? '../empty.css',
      view: `./${view}`,
    },
  },
}
