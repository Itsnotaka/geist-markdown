// Browsers shape each line on its own, so line feeds become U+240A to keep the text in one run.
export const flat = md => '\u240a' + glue(md).replaceAll('\n', '\u240a').replaceAll(' ', '\u00a0')
// WebKit also measures between break opportunities, so remove those: U+202F after punctuation,
// and no-break forms of - and |. The font draws all three as you would expect.
const webkit = CSS.supports('-webkit-nbsp-mode: space')
const glue = md => webkit ? md.replaceAll('-', '\u2011').replaceAll('|', '\u2502').replace(/[^\w\s\u2011\u2502]/gu, '$&\u202f') : md
