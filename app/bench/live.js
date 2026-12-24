// The benchmark for a visitor: the same work that bench/run.mjs records, with fewer samples.
import { contenders } from './contenders.js'
import { createStage, plainly, ready, work } from './work.js'

// Calls show(kind, { id: milliseconds }) after each kind: mount, edit, and stream, which is one piece near the end.
export async function live({ size = 5000, lazy = false } = {}, show) {
  const stage = createStage('opacity: 0; pointer-events: none; z-index: -1')
  stage.inert = true
  try {
    const subjects = await Promise.all(contenders.map(contender => plainly(contender, stage, lazy)))
    await ready(subjects[0])
    for (const kind of ['mount', 'edit', 'stream']) {
      const results = await work(subjects, { kind, size, lazy, minimum: 9, runs: 2, last: 15 })
      show(kind, Object.fromEntries(results.map(({ median }, i) => [subjects[i].id, median])))
    }
  } finally {
    stage.remove()
  }
}
