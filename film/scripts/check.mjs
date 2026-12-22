#!/usr/bin/env node
/**
 * Run after any change to timing.   pnpm check
 *  1. Tweens fighting over one property of one element (the usual cause of a jump).
 *  2. Scrub exactness: a sample of frames screenshotted in order, then in shuffled order; any difference
 *     means some state depends on what was shown before (an impure onFrame hook, state set outside the timeline).
 */
import { describe, openFilm, shuffle } from './lib.mjs'

const film = await openFilm(5198)
let failed = false
try {
  const page = await film.open(await film.browser.newContext({ deviceScaleFactor: 0.5 }))
  const info = await page.evaluate(() => {
    const { duration, fps, width, height, scenes } = window.__video
    return { duration, fps, width, height, scenes }
  })
  console.log(describe(info))
  await page.setViewportSize({ width: info.width, height: info.height })

  const clashes = await page.evaluate(() => window.__video.overlaps())
  if (clashes.length) {
    failed = true
    console.log(`\n${clashes.length} overlapping tweens:\n` + clashes.map((c) => '  ' + c).join('\n'))
  } else console.log('\nNo overlapping tweens.')

  // Frames to compare: 40 spread over the film, plus the first and last frame of every scene.
  const last = Math.round(info.duration * info.fps) - 1
  const set = new Set(Array.from({ length: 40 }, (_, i) => Math.round((i / 39) * last)))
  for (const s of info.scenes) for (const f of [Math.round(s.start * info.fps), Math.round(s.end * info.fps) - 1]) set.add(Math.min(last, Math.max(0, f)))
  const frames = [...set].sort((a, b) => a - b)
  const shot = async (f) => {
    await page.evaluate((t) => window.__video.show(t), f / info.fps)
    return page.screenshot({ type: 'png' })
  }
  const inOrder = new Map()
  for (const f of frames) inOrder.set(f, await shot(f))
  const differ = []
  for (const f of shuffle(frames)) if (!(await shot(f)).equals(inOrder.get(f))) differ.push(f)
  if (differ.length) {
    failed = true
    console.log(`${differ.length} of ${frames.length} frames differ when seeked out of order: ` + differ.map((f) => `${(f / info.fps).toFixed(2)}s`).join(', '))
  } else console.log(`Scrub exact: ${frames.length} frames identical in and out of order.`)
} finally {
  await film.close()
}
process.exitCode = failed ? 1 : 0
