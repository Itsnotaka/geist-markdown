import { rng } from './dom'

/** Every kind of sound in the film. Add a kind here and a voice in `voices` below. */
export type SoundKind =
  | 'key' // one typed character
  | 'sweep' // letters travelling; `dur` in seconds
  | 'note' // something coming to rest; `pitch` in Hz

export interface SoundCue {
  /** Seconds, film time. */
  t: number
  kind: SoundKind
  /** −1 (left) … 1 (right). */
  pan?: number
  /** Relative loudness, 1 = the kind's normal level. */
  gain?: number
  dur?: number
  pitch?: number
}

export interface Sound {
  l: Float32Array
  r: Float32Array
  sampleRate: number
}

const SR = 48000

/** Renders the cues to a stereo buffer. Pure: the same cues always give the same samples. */
export function synthesize(cues: SoundCue[], duration: number, opts: { volume?: number } = {}): Sound {
  const n = Math.ceil(duration * SR)
  const l = new Float32Array(n)
  const r = new Float32Array(n)
  const rand = rng(1)
  const vol = opts.volume ?? 0.5
  const put = (i: number, s: number, pan: number) => {
    if (i < 0 || i >= n) return
    const a = ((Math.min(1, Math.max(-1, pan)) + 1) * Math.PI) / 4
    l[i] += s * Math.cos(a)
    r[i] += s * Math.sin(a)
  }
  const voices: Record<SoundKind, (c: SoundCue, i0: number, g: number, pan: number) => void> = {
    key: (_, i0, g, pan) => {
      const f = 1500 + rand() * 500
      for (let k = 0, low = 0; k < 0.03 * SR; k++) {
        low += 0.25 * (rand() * 2 - 1 - low)
        put(i0 + k, (low + 0.25 * Math.sin((2 * Math.PI * f * k) / SR)) * Math.exp(-k / (0.004 * SR)) * g * 0.35, pan)
      }
    },
    sweep: (c, i0, g) => {
      const len = (c.dur ?? 1) * SR
      for (let k = 0, a = 0, b = 0; k < len; k++) {
        const p = k / len
        const cut = 0.02 + 0.1 * Math.sin(Math.PI * p)
        a += cut * (rand() * 2 - 1 - a)
        b += cut * (a - b)
        put(i0 + k, b * Math.sin(Math.PI * p) ** 2 * g * 1.6, p * 1.2 - 0.6)
      }
    },
    note: (c, i0, g, pan) => {
      const f = c.pitch ?? 220
      const len = (c.dur ?? 1.6) * SR
      for (let k = 0; k < len; k++) {
        const w = (2 * Math.PI * f * k) / SR
        const env = Math.min(1, k / (0.012 * SR)) * Math.exp(-k / (len * 0.25)) * Math.min(1, (len - k) / (0.05 * SR))
        put(i0 + k, (Math.sin(w) + 0.3 * Math.sin(2 * w) + 0.08 * Math.sin(3 * w)) * env * g * 0.28, pan)
      }
    },
  }
  for (const c of cues) voices[c.kind](c, Math.round(c.t * SR), vol * (c.gain ?? 1), c.pan ?? 0)
  return { l, r, sampleRate: SR }
}

/** 16-bit stereo WAV, base64, for the renderer. */
export function wavBase64(s: Sound): string {
  const n = s.l.length
  const v = new DataView(new ArrayBuffer(44 + n * 4))
  const text = (o: number, str: string) => [...str].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)))
  text(0, 'RIFF')
  v.setUint32(4, 36 + n * 4, true)
  text(8, 'WAVEfmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 2, true)
  v.setUint32(24, s.sampleRate, true)
  v.setUint32(28, s.sampleRate * 4, true)
  v.setUint16(32, 4, true)
  v.setUint16(34, 16, true)
  text(36, 'data')
  v.setUint32(40, n * 4, true)
  const pcm = (x: number) => Math.round(Math.max(-1, Math.min(1, x)) * 32767)
  for (let i = 0; i < n; i++) {
    v.setInt16(44 + i * 4, pcm(s.l[i]), true)
    v.setInt16(46 + i * 4, pcm(s.r[i]), true)
  }
  const bytes = new Uint8Array(v.buffer)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}
