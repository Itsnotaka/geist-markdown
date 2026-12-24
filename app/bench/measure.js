// The method of Pierre's benchmark (packages/highlights/benchmark/measure.ts), for work that has to be done once per sample:
// every case warms up, then the cases take turns, a different one first each round, until each has had its time and enough samples.
export async function measure(cases, { warmup = 200, budget = 1500, minimum = 20, pause } = {}) {
  const states = cases.map(run => ({ run, samples: [], elapsed: 0, count: 0 }))
  for (const warm of [true, false]) {
    for (const state of states) state.elapsed = state.count = 0
    const done = state => state.elapsed >= (warm ? warmup : budget) && state.count >= (warm ? 3 : minimum)
    for (let round = 0; !states.every(done); round++) {
      for (let i = 0; i < states.length; i++) {
        const state = states[(round + i) % states.length]
        if (done(state)) continue
        const time = await state.run(state.count++)       // the case prepares itself and returns the milliseconds that count
        state.elapsed += time
        if (!warm) state.samples.push(time)
      }
      await pause?.()
    }
  }
  return states.map(({ samples }) => summary(samples))
}

export function summary(samples) {
  const sorted = [...samples].sort((a, b) => a - b), half = sorted.length >> 1
  return {
    median: sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2,
    p95: sorted[Math.ceil(sorted.length * .95) - 1],
    samples: sorted.length,
  }
}
