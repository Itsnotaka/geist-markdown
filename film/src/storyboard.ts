import type { Scene } from './scenes'

export const video = { width: 1920, height: 1080, fps: 60 }

/** The website's look, in its dark theme. */
export const theme = {
  /** CSS custom properties set on #stage. */
  vars: { '--bg': '#000', '--fg': '#ededed', '--dim': '#a1a1a1', '--line': '#2e2e2e', '--font': "'Geist', sans-serif" } as Record<string, string>,
  motion: {
    /** Arrivals: quick, then a long rest. */
    settle: '0.16, 1, 0.3, 1',
    /** Letters crossing the stage: leave and land softly. */
    travel: '0.65, 0, 0.2, 1',
    /** The box edge, moved as if by hand. */
    glide: '0.6, 0, 0.3, 1',
  } as Record<string, string>,
  /** Overall level of the synthesised sound, 0..1. */
  sound: { volume: 0.6 },
}

export const storyboard: Scene[] = [
  {
    id: 'transform', type: 'transform', duration: 7.6,
    x: 240, y: 104, rawSize: 44, size: 50, narrow: 17,
    css: 'font-family: "Geist Markdown";',
    at: { type: [0.15, 2.0], css: [2.25, 2.95], morph: [3.15, 4.65], narrow: [5.35, 6.6], out: 7.25 },
  },
  {
    id: 'title', type: 'title', duration: 2.7, overlap: 0.3,
    x: 240, lines: ['A font that', 'renders markdown'], url: 'geist-markdown.vercel.app',
    at: { title: 0.25, url: 0.65 },
  },
]
