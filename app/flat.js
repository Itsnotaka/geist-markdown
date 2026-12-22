// Browsers shape each line on its own, so line feeds become U+240A to keep the text in one run.
// WebKit also measures between break opportunities. For it, remove those with U+202F after
// punctuation and no-break forms of - and |. The font draws all three as you would expect.
// Self-contained, because page.tsx also inlines its source to run before the first paint.
export function flat(md, webkit) {
  if (webkit) md = md.replaceAll('-', '\u2011').replaceAll('|', '\u2502').replace(/[^\w\s\u2011\u2502]/gu, '$&\u202f')
  return '\u240a' + md.replaceAll('\n', '\u240a').replaceAll(' ', '\u00a0')
}

export const isWebKit = () => CSS.supports('-webkit-nbsp-mode: space')
