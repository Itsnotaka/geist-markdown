// Browsers shape each line on its own, so line feeds become U+240A to keep the text in one run.
// Emoji would get a run of their own too, so symbols that are not emoji stand in for them: U+1FB3C and up,
// in the order of the list below, which font/build.py reads. The last one is for every other emoji.
// Firefox shapes up to 32 characters word by word. U+202F, which the font draws as nothing, makes the text longer.
// WebKit also measures between break opportunities. For it, remove those with stand-ins for -, | and dashes,
// and with U+202F after the punctuation that allows a break. The font draws them all as you would expect, and other
// browsers do too, so text that has to do for all of them, as from a server, is the text for WebKit.
// Tabs and carriage returns would end the run as well.
// Self-contained, because page.tsx also inlines its source to run before the first paint.
export function flat(md, webkit) {
  const drawn = [...'ℹ⏱☑⚠⚡⛔✅✏✔✖✨❌❓❗❤➡⭐🌐🎉🎯🏆🐛👀👇👉👋👍👎💡💪💬💭💻📁📄📅📈📉📊📋📌📚📝📦🔄🔍🔑🔒🔗🔥🔧🔴🔵🗑😅😊🙏🚀🚨🚫🛑🛠🟡🟢🤔🤖🧠🧩🧪']
  md = md
    .replace(/(?![©®™])\p{Extended_Pictographic}(?:\p{EMod}|\ufe0f|\u200d\p{Extended_Pictographic})*|\p{RI}{2}/gu, emoji => {
      const index = drawn.indexOf(String.fromCodePoint(emoji.codePointAt(0)))
      return String.fromCodePoint(0x1fb3c + (index < 0 ? drawn.length : index))
    })
    .replace(/\ufe0f?\u20e3/g, '')      // keycaps keep their digit
    .replace(/\r\n?/g, '\n').replaceAll('\t', '    ')
  if (webkit) {
    md = md.replaceAll('-', '\u2011').replaceAll('|', '\u2502').replaceAll('\u2013', '\u2504').replaceAll('\u2014', '\u2501')
      .replace(/[!?/}”…¢£¤¥°±−€](?! )|[^\w\s\u2011\u2502](?=[(<[{]|[^\0-\x7f\u2011\u2502])/gu, '$&\u202f')
  }
  return ('\u240a' + md.replaceAll('\n', '\u240a').replaceAll(' ', '\u00a0')).padEnd(33, '\u202f')
}

// False where there is no CSS to ask, as on a server or in React Native.
export const isWebKit = () => typeof CSS !== 'undefined' && CSS.supports('-webkit-nbsp-mode: space')
