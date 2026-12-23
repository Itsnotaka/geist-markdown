import type { Scene } from './scenes'

export const video = { width: 1920, height: 1080, fps: 60 }

/** The website's look, in its dark theme. */
export const theme = {
  /** CSS custom properties set on #stage. */
  vars: { '--bg': '#000', '--fg': '#ededed', '--dim': '#a1a1a1', '--font': "'Geist', sans-serif" } as Record<string, string>,
  motion: {
    /** Arrivals: quick, then a long rest. */
    settle: '0.16, 1, 0.3, 1',
    /** Letters crossing from sheet to sheet: leave and land softly. */
    travel: '0.65, 0, 0.2, 1',
    /** The camera, moved as if by hand. */
    glide: '0.6, 0, 0.3, 1',
  } as Record<string, string>,
  /** Overall level of the synthesised sound, 0..1. */
  sound: { volume: 0.6 },
}

export const storyboard: Scene[] = [
  {
    id: 'climb', type: 'climb', duration: 10,
    size: 50,
    // the camera of Isometric.aep
    iso: { turn: [45, 35, 30], gap: 400 },
    sheets: [
      { name: 'Geist Dark', palette: 'dark', bg: '#000000', fg: '#ededed', line: '#4a4a4a' },
      { name: 'GitHub Dark', palette: 'github-dark-default', bg: '#0d1117', fg: '#f0f6fc', line: '#3d444d' },
      { name: 'GitHub Light', palette: 'github-light-default', bg: '#ffffff', fg: '#1f2328', line: '#d1d9e0' },
    ],
    title: { lines: ['A font that', 'streams markdown'], url: 'geist-markdown.vercel.app', size: 190 },
    // level: height in sheets · down: point of the page in the middle of the frame, 0 top, 1 bottom
    camera: [
      { at: [0, 0], level: 0, down: 0.14, zoom: 1.75 },
      { at: [0.5, 4.5], level: 0, down: 0.56, zoom: 1.15 },
      { at: [4.5, 5.65], level: 0.8, down: 0.5, zoom: 1 },
      { at: [5.8, 6.95], level: 1.75, down: 0.5, zoom: 1 },
      { at: [7.3, 8.45], level: 5.4, down: 0.5, zoom: 1 },
    ],
    at: { stream: [0.2, 4.1], lifts: [[4.45, 5.7], [5.75, 7.0]], title: 7.75, url: 8.2 },
  },
]
