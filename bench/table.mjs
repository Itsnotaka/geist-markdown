// The report as text: a table for each set of conditions, a row for each contender.
const names = { font: 'Geist Markdown', pierre: 'marked + Pierre', highlightjs: 'marked + highlight.js', shiki: 'marked + Shiki', marked: 'marked, no colors' }
const ms = n => n === undefined ? '—' : n < 10 ? n.toFixed(2) : n < 100 ? n.toFixed(1) : `${Math.round(n)}`
const kb = n => n ? (n / 1000).toFixed(1) : '—'
const chars = n => n.toLocaleString('en')

function table(title, head, rows) {
  const cells = [head, ...rows], widths = head.map((_, i) => Math.max(...cells.map(row => `${row[i]}`.length)))
  const line = row => row.map((cell, i) => i ? `${cell}`.padStart(widths[i]) : `${cell}`.padEnd(widths[i])).join('  ')
  console.log(`\n${title}\n${line(head)}\n${widths.map(width => '─'.repeat(width)).join('  ')}\n${rows.map(line).join('\n')}`)
}
const groups = (rows, ...keys) => Object.values(Object.groupBy(rows, row => keys.map(key => row[key]).join()))

export function print({ load = [], work = [], react = [] }) {
  for (const group of groups(load, 'condition', 'app', 'size', 'layout')) {
    const { condition, app, size, layout } = group[0]
    table(`LOAD ${app}, ${chars(size)} characters, ${layout}, ${condition}. Milliseconds, main thread in CPU time; kB as transferred`,
      ['', 'first text', 'document', 'p95', 'script', 'style', 'layout', 'paint', 'parse', 'other', 'HTML', 'JS', 'CSS', 'font', 'nodes', 'heap MB'],
      group.map(({ contender, first, done, main, bytes, nodes, heap }) => [names[contender], ms(first.median), ms(done.median), ms(done.p95),
        ...['script', 'style', 'layout', 'paint', 'parse', 'other'].map(key => ms(main[key])),
        ...['html', 'js', 'css', 'font'].map(key => kb(bytes[key])), chars(nodes), (heap / 1e6).toFixed(1)]))
  }
  for (const [title, rows] of [['WORK', work], ['REACT', react]]) {
    for (const group of groups(rows, 'browser', 'layout')) {
      const kinds = ['mount', 'edit', 'stream'].filter(kind => group.some(row => row.kind === kind)), complete = group[0].layout === 'complete'
      table(`${title} ${group[0].browser}, ${group[0].layout} layout. Milliseconds to finished layout, median (p95)`,
        ['', 'characters', ...kinds.map(kind => kind === 'stream' ? 'chunk near the end' : kind), ...complete ? ['whole stream'] : []],
        groups(group, 'size', 'contender').map(rows => {
          const by = kind => rows.find(row => row.kind === kind)
          return [names[rows[0].contender], chars(rows[0].size), ...kinds.map(kind => by(kind) ? `${ms(by(kind).median)} (${ms(by(kind).p95)})` : '—'), ...complete ? [ms(by('stream')?.total?.median)] : []]
        }))
    }
  }
}
