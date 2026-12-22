import { Playground } from './playground'

const repo = 'https://github.com/Itsnotaka/geist-markdown'
const css = `@font-face { font-family: "Geist Markdown"; src: url("GeistMarkdown.woff2"); }
.markdown-box { container-type: inline-size; }
.markdown {
  --size: 16px;
  font: var(--size) "Geist Markdown";
  font-variation-settings: "MEAS" calc(100cqw / var(--size));
  font-palette: light;
  white-space: pre;
  writing-mode: vertical-lr;
  text-orientation: sideways;
  text-rendering: geometricPrecision;
  text-shadow: 0 0 40em transparent;
}`
const js = String.raw`el.textContent = '\u240a' + md.replaceAll('\n', '\u240a').replaceAll(' ', '\u00a0')`

export default function Page() {
  return (
    <main>
      <div className="prose">
        <h1>Geist Markdown</h1>
        <p>An OpenType font that parses and lays out markdown. The rendering below is one text node holding the source. Headings, lists, tables, code colors, line breaks and height come from the font.</p>
        <a href="/GeistMarkdown.woff2" download>Download WOFF2</a>
        <a href="/GeistMarkdown.ttf" download>Download TTF</a>
        <a href={repo}>GitHub</a>
      </div>
      <Playground />
      <div className="prose">
        <h2>Use it</h2>
        <pre>{css}</pre>
        <pre>{js}</pre>
        <p>Browsers shape each line separately, so line feeds become a visible character that keeps the document in one run. Safari needs a few more substitutions, see <a href={`${repo}/blob/main/app/flat.js`}>flat.js</a>.</p>
        <h2>How it works</h2>
        <p>The parser is twelve small state machines compiled to glyph substitutions. An invisible glyph next to each character holds its state. Line breaking is another pass, whose state is the space left on the line. The <a href={repo}>README</a> covers the rest.</p>
        <h2>Limits</h2>
        <p>Links can&apos;t be clicked. Copied text contains the substituted characters. It covers common markdown in Latin script, not all of CommonMark and no emoji. It is much slower than a JavaScript parser, because every edit shapes the whole document again.</p>
        <footer>Inspired by <a href="https://geist-mono-highlight.vercel.app">Geist Mono Highlight</a> by Shu Ding. Code is MIT, the font is under the <a href="/OFL.txt">SIL Open Font License</a>. Not affiliated with Vercel.</footer>
      </div>
    </main>
  )
}
