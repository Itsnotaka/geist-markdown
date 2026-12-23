#!/usr/bin/env node
/**
 *   pnpm render                      out/video.mp4 at stage size (--height 720 draft, 2160 4K)
 *   pnpm render --scene <id>         out/<id>.mp4      --from 2 --to 4.5   a time range
 *   pnpm still 3.5                   out/still-3.50.png
 *   pnpm render --sheet 4            out/sheet.jpg, 4 frames per second of film
 *   --crop x,y,w,h                   with still/sheet: only that rectangle, in stage px
 *   pnpm render --remux              new soundtrack onto out/video.mp4, no redraw
 *   --audio file · --no-sound · --crf 20 · --preset medium · --workers n · --out path
 */
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { describe, frameTimes, openFilm, root } from './lib.mjs'

const { values: arg, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string' }, height: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' },
    scene: { type: 'string' }, still: { type: 'boolean' }, sheet: { type: 'string' }, crop: { type: 'string' },
    workers: { type: 'string' }, audio: { type: 'string' }, 'no-sound': { type: 'boolean' }, remux: { type: 'boolean' },
    crf: { type: 'string', default: '20' }, preset: { type: 'string', default: 'medium' },
  },
})
mkdirSync(resolve(root, 'out'), { recursive: true })
const film = await openFilm(5199)

try {
  const probe = await film.browser.newContext()
  const probePage = await film.open(probe)
  const info = await probePage.evaluate(() => {
    const { duration, fps, width, height, scenes } = window.__video
    return { duration, fps, width, height, scenes }
  })
  console.log(describe(info))
  let soundPath
  if (!arg.still && !arg.sheet && !arg.audio && !arg['no-sound']) {
    const wav = await probePage.evaluate(() => window.__video.wav())
    if (wav) writeFileSync((soundPath = resolve(root, 'out/sound.wav')), Buffer.from(wav, 'base64'))
  }
  await probe.close()

  if (arg.remux) {
    const audio = arg.audio ? resolve(arg.audio) : soundPath
    if (!audio) throw new Error('No soundtrack to remux: the film has no cues (or --no-sound was given)')
    const target = resolve(root, arg.out ?? 'out/video.mp4')
    const tmp = target.replace(/\.mp4$/, '.remux.mp4')
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', target, '-i', audio, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-shortest', '-movflags', '+faststart', tmp])
    renameSync(tmp, target)
    console.log(`${target}  (new soundtrack)`)
    process.exit(0)
  }

  const context = await film.browser.newContext({
    viewport: { width: info.width, height: info.height },
    deviceScaleFactor: Number(arg.height ?? info.height) / info.height,
  })
  const [cx, cy, cw, ch] = arg.crop ? arg.crop.split(',').map(Number) : []
  const clip = arg.crop ? { x: cx, y: cy, width: cw, height: ch } : undefined
  const seekTo = (page, t) => page.evaluate((time) => window.__video.show(time), t)

  if (arg.still) {
    const t = Number(positionals[0] ?? 0)
    const page = await film.open(context)
    await seekTo(page, t)
    const path = resolve(root, arg.out ?? `out/still-${t.toFixed(2)}.png`)
    await page.screenshot({ path, clip })
    console.log(path)
  } else {
    let from = Number(arg.from ?? 0)
    let to = Number(arg.to ?? info.duration)
    if (arg.scene) {
      const s = info.scenes.find((s) => s.id === arg.scene)
      if (!s) throw new Error(`No scene "${arg.scene}". Scenes: ${info.scenes.map((s) => s.id).join(', ')}`)
      ;[from, to] = [s.start, s.end]
    }
    // A contact sheet samples sparsely; a video renders every frame.
    const fps = Number(arg.sheet ?? info.fps)
    const frames = frameTimes(from, to, fps)
    const out = resolve(root, arg.out ?? (arg.sheet ? 'out/sheet.jpg' : arg.scene ? `out/${arg.scene}.mp4` : 'out/video.mp4'))
    const input = ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-']
    const audio = arg.audio ? resolve(arg.audio) : soundPath
    const cols = 6
    const ffArgs = arg.sheet
      ? [...input, '-vf', `scale=480:-1,tile=${cols}x${Math.ceil(frames.length / cols)}:padding=4`, '-frames:v', '1', '-q:v', '3', out]
      : [
          ...input,
          ...(audio ? ['-ss', String(from), '-i', audio] : []),
          '-c:v', 'libx264', '-preset', arg.preset, '-crf', arg.crf, '-pix_fmt', 'yuv420p',
          '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-movflags', '+faststart',
          ...(audio ? ['-c:a', 'aac', '-b:a', '256k', '-shortest'] : []),
          out,
        ]
    const ff = spawn('ffmpeg', ffArgs, { stdio: ['pipe', 'inherit', 'inherit'] })
    const ffDone = new Promise((res, rej) => ff.on('close', (c) => (c ? rej(new Error(`ffmpeg exited ${c}`)) : res())))

    const workers = Math.min(Number(arg.workers ?? Math.max(2, Math.floor(availableParallelism() / 2))), frames.length)
    const pages = await Promise.all(Array.from({ length: workers }, () => film.open(context)))
    const started = Date.now()
    const ready = new Map()
    let next = 0
    let written = 0
    let flushing = false
    let reported = 0
    // Frames go to ffmpeg strictly in order, and only as fast as it takes them: otherwise 4K renders overflow the pipe (EINVAL).
    const flush = async () => {
      if (flushing) return
      flushing = true
      while (ready.has(written)) {
        const ok = ff.stdin.write(ready.get(written))
        ready.delete(written++)
        if (!ok) await new Promise((r) => ff.stdin.once('drain', r))
      }
      flushing = false
      if (process.stdout.isTTY) process.stdout.write(`\r${written}/${frames.length} frames`)
      else if (written - reported >= frames.length / 10) console.log(`${(reported = written)}/${frames.length} frames`)
    }
    await Promise.all(
      pages.map(async (page) => {
        while (next < frames.length) {
          const i = next++
          while (i - written > workers * 8) await new Promise((r) => setTimeout(r, 4))
          await seekTo(page, frames[i])
          ready.set(i, await page.screenshot({ type: 'jpeg', quality: 96, clip }))
          await flush()
        }
      }),
    )
    while (ready.size) await flush()
    ff.stdin.end()
    await ffDone
    const what = arg.sheet ? `${frames.length} frames from ${from.toFixed(2)}s, ${(1 / fps).toFixed(2)}s apart, ${cols} per row` : `${frames.length} frames, ${(to - from).toFixed(2)}s${audio ? ', with sound' : ''}`
    console.log(`\n${out}  (${what}; ${((Date.now() - started) / 1000).toFixed(1)}s)`)
  }
} finally {
  await film.close()
}
