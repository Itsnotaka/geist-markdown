import './style.css'
import gsap from 'gsap'
import { el } from './engine/dom'
import { registerMotion } from './engine/motion'
import { synthesize, wavBase64, type Sound } from './engine/sound'
import { buildStage, findOverlaps, type Stage } from './engine/stage'
import { storyboard, theme, video } from './storyboard'

declare global {
  interface Window {
    /** Driven by scripts/render.mjs, check.mjs and trace.mjs. */
    __video?: {
      duration: number; fps: number; width: number; height: number
      scenes: Stage['scenes']; cues: Stage['cues']
      seek(t: number): void
      show(t: number): Promise<void>
      overlaps(): string[]
      get(selector: string, prop: string): number
      wav(): Promise<string>
    }
  }
}

const stageEl = document.getElementById('stage')!
const viewport = document.getElementById('viewport')!

async function boot() {
  const { width: W, height: H, fps } = video
  Object.assign(stageEl.style, { width: `${W}px`, height: `${H}px` })
  for (const [name, value] of Object.entries(theme.vars)) stageEl.style.setProperty(name, value)
  // Scenes measure text while building, so every declared face must be loaded first.
  await Promise.all([...document.fonts].map((f) => f.load().catch(() => undefined)))
  await document.fonts.ready
  registerMotion(theme.motion)
  const stage = buildStage(stageEl, storyboard, W, H)
  window.__video = {
    duration: stage.duration, fps, width: W, height: H, scenes: stage.scenes, cues: stage.cues,
    seek: stage.seek,
    // `seek` plus waiting for anything asynchronous (video elements) to reach that exact frame.
    show: async (t) => stage.seek(t),
    overlaps: () => findOverlaps(stage.master, stage.scenes),
    get: (selector, prop) => {
      const node = stageEl.querySelector(selector)
      return node ? Number(gsap.getProperty(node, prop)) : NaN
    },
    wav: async () => (stage.cues.length ? wavBase64(soundtrack(stage)) : ''),
  }
  for (const c of window.__video.overlaps()) console.warn('Overlapping tweens:', c)
  if (new URLSearchParams(location.search).has('render')) return void document.body.classList.add('render')
  player(stage)
}

let track: Sound | undefined
const soundtrack = (stage: Stage) => (track ??= synthesize(stage.cues, stage.duration, theme.sound))

function player(stage: Stage) {
  const { master, duration, scenes } = stage
  const { width: W, height: H, fps } = video
  const fit = () => {
    const s = Math.min(viewport.clientWidth / W, viewport.clientHeight / H)
    stageEl.style.transform = `translate(${(viewport.clientWidth - W * s) / 2}px, ${(viewport.clientHeight - H * s) / 2}px) scale(${s})`
  }
  addEventListener('resize', fit)
  fit()

  // Sound: one buffer, started at the playhead (plus the output device's latency) whenever playback starts or jumps.
  let muted = localStorage.getItem('muted') === '1'
  let audio: AudioContext | undefined
  let buffer: AudioBuffer | undefined
  let source: AudioBufferSourceNode | undefined
  let started = { film: 0, clock: 0 }
  const quiet = () => {
    source?.stop()
    source = undefined
  }
  const sound = () => {
    quiet()
    if (muted || master.paused() || !stage.cues.length) return
    audio ??= new AudioContext()
    void audio.resume()
    if (!buffer) {
      const s = soundtrack(stage)
      buffer = audio.createBuffer(2, s.l.length, s.sampleRate)
      buffer.getChannelData(0).set(s.l)
      buffer.getChannelData(1).set(s.r)
    }
    source = audio.createBufferSource()
    source.buffer = buffer
    source.connect(audio.destination)
    const latency = (audio.outputLatency || 0) + (audio.baseLatency || 0)
    const film = master.time()
    source.start(0, Math.min(Math.max(0, film + latency), duration - 0.01))
    started = { film, clock: audio.currentTime }
  }

  const ui = document.getElementById('ui')!
  const row = el('div', 'row', ui)
  const playBtn = el('button', '', row, 'play')
  const time = el('span', '', row)
  const hint = el('span', '', row)
  const track = el('div', 'track', ui)
  const segs = scenes.map((s) => {
    const seg = el('div', 'seg', track, s.id)
    Object.assign(seg.style, { left: `${(s.start / duration) * 100}%`, width: `${((s.end - s.start) / duration) * 100}%` })
    return seg
  })
  const head = el('div', 'head', track)
  let loop: { start: number; end: number } | undefined
  const setHint = () => (hint.textContent = `space play · ←/→ frame · shift+←/→ 1s · [ / ] scene · L loop${loop ? ' (on)' : ''} · M sound ${muted ? 'off' : 'on'}`)
  setHint()

  const seek = (t: number) => {
    stage.seek(Math.min(Math.max(t, 0), duration))
    if (source) sound()
  }
  gsap.ticker.add(() => {
    if (loop && !master.paused() && master.time() >= loop.end - 1e-3) {
      master.time(loop.start)
      sound()
    }
    if (source && master.paused()) quiet()
    // Picture and sound run on different clocks: re-align if they drift apart.
    if (source && audio && Math.abs(started.film + (audio.currentTime - started.clock) - master.time()) > 0.06) sound()
    const t = master.time()
    time.textContent = `${t.toFixed(2)} / ${duration.toFixed(2)}s  f${Math.round(t * fps)}`
    head.style.left = `${(t / duration) * 100}%`
    scenes.forEach((s, i) => segs[i].classList.toggle('on', t >= s.start && t < s.end))
    playBtn.textContent = master.paused() ? 'play' : 'pause'
    sessionStorage.setItem('t', String(t))
  })
  const toggle = () => {
    if (!master.paused()) return void master.pause()
    if (master.time() >= duration - 1e-3) stage.seek(0)
    master.play()
    sound()
  }
  playBtn.onclick = toggle
  const scrub = (e: PointerEvent) => {
    const r = track.getBoundingClientRect()
    seek(((e.clientX - r.left) / r.width) * duration)
  }
  track.onpointerdown = (e) => {
    track.setPointerCapture(e.pointerId)
    scrub(e)
    track.onpointermove = scrub
  }
  track.onpointerup = () => (track.onpointermove = null)
  addEventListener('keydown', (e) => {
    const t = master.time()
    const step = e.shiftKey ? 1 : 1 / fps
    const key = e.key.toLowerCase()
    if (e.key === ' ') toggle()
    else if (e.key === 'ArrowRight') seek(Math.round((t + step) * fps) / fps)
    else if (e.key === 'ArrowLeft') seek(Math.round((t - step) * fps) / fps)
    else if (e.key === ']') seek(scenes.find((s) => s.start > t + 1e-3)?.start ?? duration)
    else if (e.key === '[') seek([...scenes].reverse().find((s) => s.start < t - 0.2)?.start ?? 0)
    else if (key === 'l') {
      const s = scenes.find((s) => t >= s.start && t < s.end)
      loop = loop || !s ? undefined : { start: s.start, end: s.end }
      setHint()
    } else if (key === 'm') {
      muted = !muted
      localStorage.setItem('muted', muted ? '1' : '0')
      sound()
      setHint()
    } else return
    e.preventDefault()
  })
  // Saving a file reloads the page: come back to the same frame.
  seek(Number(sessionStorage.getItem('t') ?? 0))
}

boot()
