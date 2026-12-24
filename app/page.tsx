import { demo } from './sample'
import { html } from 'geist-markdown'
import { Benchmark } from './benchmark'
import { about, recorded } from './recorded'
import { Start } from './start'

const repo = 'https://github.com/Itsnotaka/geist-markdown'

const install = `pnpm add "github:Itsnotaka/geist-markdown#path:/package"`
const react = `import { Markdown } from 'geist-markdown/react'
import 'geist-markdown/style.css'

<Markdown text={reply} streaming={!done} />`

const css = `@font-face {
  font-family: "Geist Markdown";
  src: url("GeistMarkdown.woff2");
}
.markdown-box { container-type: inline-size; }
.markdown {
  --size: 16px;
  font: var(--size) "Geist Markdown";
  font-variation-settings:
    "MEAS" calc(100cqw / var(--size));
  font-palette: light;
  white-space: pre;
  writing-mode: vertical-lr;
  text-orientation: sideways;
  text-rendering: geometricPrecision;
  text-shadow: 0 0 40em transparent;
}
@supports (-moz-appearance: none) {
  .markdown { text-shadow: none; }
}`
const js = String.raw`el.textContent = '\u240a' + markdown
  .replaceAll('\n', '\u240a')
  .replaceAll(' ', '\u00a0')`

// What two of the font's passes say about each character: bold or not.
const text = [...'**yes** **no']
const passes = [
  { title: 'Left to right', detail: 'Text after ** is marked bold until another ** closes it.', bold: [2, 3, 4, 10, 11] },
  { title: 'Right to left', detail: 'From the end, only text with a closing ** ahead stays bold.', bold: [2, 3, 4] },
]

const limits = [
  ['Links', 'Drawn, but not clickable.'],
  ['Copying', 'Copied text contains the substituted characters. Emoji do not survive.'],
  ['Screen readers', 'They read the raw markdown.'],
  ['Coverage', 'Common markdown only. HTML, nested quotes and reference links are missing.'],
  ['Scripts', 'Latin only. Other scripts fall back to another font and break the layout around them.'],
  ['Emoji', 'The font draws 69 of them, in one color. The rest share a placeholder.'],
]

const Actions = () => (
  <div className="actions">
    <a className="pill primary" href="/GeistMarkdown.woff2" download>Download WOFF2</a>
    <a className="pill" href={repo}>View source ↗</a>
  </div>
)

export default function Page() {
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <nav className="wrap" aria-label="Main">
        <a className="name" href="#main">Geist Markdown</a>
        <a href="#how">How it works</a>
        <a href="#use">Use it</a>
        <a href="#speed">Speed</a>
      </nav>
      <main id="main" className="wrap">
        <div className="hero">
          <h1>A font that renders markdown</h1>
          <div>
            <p>The page holds raw markdown as plain text. An OpenType font parses it, breaks the lines, and lays out headings, lists, tables, code, and emoji, even while a reply is still streaming in.</p>
            <Actions />
          </div>
        </div>

        <section className="playground" aria-label="Playground">
          <div className="panes">
            <div>
              <div className="bar">
                <label htmlFor="source">Markdown</label>
                <label><input type="checkbox" id="live" /> Use the font here</label>
              </div>
              <textarea id="source" spellCheck={false} defaultValue={demo} />
            </div>
            <div>
              <div className="bar">
                <span id="stats">Rendered by the font</span>
                <label><input type="checkbox" id="off" /> Font off</label>
                <select id="theme" aria-label="Theme" defaultValue="geist">
                  <option value="geist">Geist</option>
                  <option value="github">GitHub</option>
                </select>
                <button id="stream">Stream</button>
                <button id="inspect" aria-expanded="false">Inspect</button>
              </div>
              <div className="scroll" tabIndex={0} role="region" aria-label="Rendered markdown">
                <div className="markdown-box">
                  <div className="markdown" id="out" suppressHydrationWarning dangerouslySetInnerHTML={{ __html: html(demo, { lazy: false }) }} />
                  <svg id="overlay" aria-hidden><path /><path /></svg>
                </div>
              </div>
            </div>
          </div>
          <div id="panel" />
          <Start />
        </section>

        <section id="how" className="split">
          <h2>Two passes decide what is bold</h2>
          <div>
            <p>
              Invisible glyphs between the words and signs hold a state. A substitution rule can read the state of the glyph
              beside it, so facts travel along the text. The parser is nine passes like these.
            </p>
            <div className="rows">
              {passes.map(({ title, detail, bold }) => (
                <div key={title}>
                  <h3>{title}</h3>
                  <div className="cells" role="img" aria-label={`Bold: ${bold.map(i => text[i]).join('')}`}>
                    {text.map((c, i) => <span key={i} className={bold.includes(i) ? 'bold' : ''}>{c}</span>)}
                  </div>
                  <p>{detail}</p>
                </div>
              ))}
              <div>
                <h3>Draw</h3>
                <div className="cells drawn"><strong>yes</strong> **no</div>
                <p>Closed markers disappear. The unclosed pair stays as typed.</p>
              </div>
            </div>
            <p>
              Line breaking is another pass, whose state is the space left on the line. Letters are stored rotated and set as
              sideways text, so the length of the text is the height of the document and the page sizes itself.
            </p>
          </div>
        </section>

        <section id="use" className="split">
          <h2>Use it in React, Next.js, Vite, or plain HTML</h2>
          <div>
            <pre tabIndex={0}>{install}</pre>
            <pre tabIndex={0}>{react}</pre>
            <p>
              In a server component this is plain HTML, with no JavaScript for the client. Vite, Vue, and Svelte can call{' '}
              <code>render(element, markdown)</code> or use the <code>&lt;geist-markdown&gt;</code> element. See{' '}
              <a href={`${repo}/tree/main/package`}>the package</a>. On iOS and Android, <a href="https://github.com/EvanBacon/geist-mono-highlight-expo">Evan Bacon’s
              Expo module</a> draws the font.
            </p>
            <h3>Without the package</h3>
            <pre tabIndex={0}>{css}</pre>
            <pre tabIndex={0}>{js}</pre>
            <p>
              Browsers shape each line separately, so newlines become a visible character that keeps the document in one run.
              Emoji, short texts, and Safari need more substitutions. Copy <a href={`${repo}/blob/main/package/flat.js`}>flat.js</a> to
              cover them. While text is still arriving, end it with ▍ and the font closes any open bold, code, or link.
            </p>
          </div>
        </section>

        <section id="speed" className="split">
          <h2>Against HTML and a highlighter</h2>
          <div>
            <p>
              The usual way is a parser that writes HTML and a highlighter that colors the code. The font is faster once a long
              document changes or grows. It is slower on a first visit if the HTML was made ahead of time, because the browser
              has to load 144 KB of font. In short documents most differences are too small to notice.
            </p>
          </div>
          <Benchmark recorded={recorded} />
          <div className="about">
            <p>
              Recorded {about.date} on {about.machine}. {about.browsers}. {about.versions}. Medians; every sample has new
              text. First screen lets the browser skip what is out of view, for every contender.
            </p>
            <p>
              <a href="/benchmark.json">All results</a> and <a href={`${repo}/tree/main/bench`}>how they are measured</a>. The
              method follows <a href="https://github.com/pierrecomputer/pierre/tree/main/packages/highlights/benchmark">Pierre’s</a>.
            </p>
          </div>
        </section>

        <section id="limits" className="split">
          <h2>What it can’t do</h2>
          <dl>
            {limits.map(([term, detail]) => <div key={term}><dt>{term}</dt><dd>{detail}</dd></div>)}
          </dl>
        </section>

        <section className="closing">
          <h2>Try it on your own text</h2>
          <Actions />
        </section>
      </main>
      <footer className="wrap">
        <p>After <a href="https://geist-mono-highlight.vercel.app">Geist Mono Highlight</a> by Shu Ding. Not affiliated with Vercel.</p>
        <p>Code is MIT. The font is under the <a href="/OFL.txt">SIL Open Font License</a>.</p>
      </footer>
    </>
  )
}
