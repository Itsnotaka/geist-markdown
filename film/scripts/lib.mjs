/** Shared by the scripts: a Vite server and a browser on the film, and the film's timeline as text. */
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

export const root = resolve(import.meta.dirname, '..')

export async function openFilm(port) {
  // If the port is taken (another film rendering), Vite moves to the next free one.
  const server = await createServer({ root, logLevel: 'error', server: { port } })
  await server.listen()
  const url = `${server.resolvedUrls.local[0]}?render`
  const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }))
  const open = async (context) => {
    const page = await context.newPage()
    page.on('pageerror', (e) => console.error('\n[page error]', e.message))
    await page.goto(url)
    await page.waitForFunction(() => window.__video, null, { timeout: 60_000 })
    return page
  }
  const close = async () => {
    await browser.close()
    await server.close()
  }
  return { browser, open, close }
}

export const describe = (info) =>
  `Film: ${info.duration.toFixed(2)}s · ${Math.round(info.duration * info.fps)} frames @ ${info.fps}fps · ${info.width}×${info.height}\n` +
  info.scenes.map((s) => `  ${s.id.padEnd(20)} ${s.type.padEnd(14)} ${s.start.toFixed(2).padStart(7)} – ${s.end.toFixed(2).padStart(7)}s`).join('\n')

/** Frame times from `from` to `to` (seconds), at `fps`. */
export function frameTimes(from, to, fps) {
  const out = []
  for (let f = Math.round(from * fps); f < Math.round(to * fps); f++) out.push(f / fps)
  return out
}

/** Deterministic shuffle, so scrub tests are repeatable. */
export function shuffle(list, seed = 7) {
  const a = [...list]
  let s = seed
  for (let i = a.length - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) % 2147483648
    const j = s % (i + 1)
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
