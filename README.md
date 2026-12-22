# Geist Markdown

An experimental OpenType font that parses and lays out markdown. The page holds the raw markdown in one text node. Headings, emphasis, lists, tables, code highlighting, line breaks and page height all come from the font's GSUB, GPOS and COLR tables. No Wasm, and no JavaScript that knows what markdown is.

It follows [Geist Mono Highlight](https://geist-mono-highlight.vercel.app) by Shu Ding, which does this for syntax highlighting. Outlines are Geist and Geist Mono.

The website in `app/` is a playground:

- **Font off** shows the same text node in a normal font.
- **Inspect** shapes that text node with HarfBuzz and draws the resulting glyph boxes over what the browser painted. If the two agree, the boxes sit on the letters and the heights match. Click a letter, or move the caret in the source, to see its symbol after every pass, with the state below it.
- **Benchmark** times the font against `marked` in the current browser.

## Use

```css
@font-face { font-family: "Geist Markdown"; src: url("GeistMarkdown.woff2"); }
.markdown-box { container-type: inline-size; }
.markdown {
  --size: 16px;
  font: var(--size) "Geist Markdown";      /* keep line-height normal */
  font-variation-settings: "MEAS" calc(100cqw / var(--size));
  font-palette: light;                     /* or dark */
  white-space: pre;
  writing-mode: vertical-lr;
  text-orientation: sideways;
  text-rendering: geometricPrecision;
  text-shadow: 0 0 40em transparent;       /* Chrome paints too small an area without it */
}
```

```js
el.textContent = '\u240a' + md.replaceAll('\n', '\u240a').replaceAll(' ', '\u00a0')
```

Browsers shape each line separately, so line feeds have to become `U+240A` for the font to see the whole document. Safari needs a few more substitutions, see `app/flat.js`.

`MEAS` is the line length in ems, from 12 to 64. At 0, the default, the font works one line at a time with normal horizontal text. That mode needs no script and runs in a `<textarea>` or a native text view, but nothing carries over between lines: no code blocks, no aligned columns.

## How it works

**Parsing.** `font/parser.py` is twelve small state machines. `font/fst.py` compiles each one to a lookup. Every character gets an invisible glyph that holds its state. A chained substitution can see glyphs it has already replaced, so state moves left to right. Reverse chained substitution (type 8) moves it right to left, which is how `**` finds out whether it is ever closed.

**Line breaking.** One pass adds up each word's width from right to left and leaves it on the space before the word. The next pass runs left to right with "units left on this line" as its state, in steps of about 1/10 em. `MEAS` picks the starting value through feature variations.

**Tables.** Each cell's width is summed onto the pipe that ends it. For each column, one pass carries the maximum down and another carries it back up.

**Position.** Every glyph is a mark attached to the glyph before it. There are no absolute coordinates, so there is no limit on rows.

**Height.** Glyphs are stored rotated a quarter turn and set as sideways vertical text. The run's length is then the document's height, and only line starts have an advance, so CSS sizes the box.

## Supported

Headings 1 to 6 (4 to 6 look the same), paragraphs with soft breaks, bold, italic, strikethrough, inline code, links, escapes, bulleted, numbered and task lists to three levels, quotes, fenced code, tables, rules.

## Limits

- Links are drawn but cannot be clicked. Images show their alt text.
- Not CommonMark. Missing: setext headings, indented code, nested quotes, lists or headings inside quotes, multi-backtick code spans, reference links, HTML, hard breaks, table alignment.
- Latin text only. Emoji and other scripts fall back to another font and are not laid out.
- Tables and code lines do not wrap. Tables have at most 7 columns.
- Copied text contains the substituted characters. Selection covers whole lines.
- Assistive technology reads the raw markdown.
- Code is highlighted by rules, picked by the language on the fence: C-like languages, Rust, Python-like languages, SQL and CSS. Anything else gets one general set.
- In Safari, a `<textarea>` using line mode has slightly wide gaps after list markers.
- In Chrome, line mode needs `white-space: pre` for nested lists.

## Benchmark

Milliseconds from new text to finished layout, median of 10, in a 640 px column on an Apple silicon Mac that was busy with other work. Painting is not included. `marked` does no code highlighting here.

| Characters | Chrome: font | Chrome: marked | Firefox: font | Firefox: marked | WebKit: font | WebKit: marked |
| --- | --- | --- | --- | --- | --- | --- |
| 1,000 | 8 | 1 | 9 | 2 | 19 | 1 |
| 5,000 | 40 | 2 | 42 | 3 | 123 | 4 |
| 10,000 | 80 | 3 | 82 | 4 | 287 | 6 |
| 50,000 | 422 | 14 | 427 | 14 | 3,212 | 22 |

These are from the first version. The font now takes about 2.4 times less CPU time to shape in HarfBuzz, so expect lower numbers in Chrome and Firefox.

The whole text is shaped again on every change, so this is also the cost of a keystroke.

## Build

```sh
pnpm install
pnpm build    # the website, into out/
pnpm font     # rebuild the fonts, needs uv: the full one in public/, and a smaller one without line mode for the website
pnpm test     # font against parser on 3,000 random documents, code colors, line wrapping
```

## Film

`film/` holds a 10 second film about the font, made in code. The site does not host the video. It is a separate project: `pnpm install` there, then `pnpm dev` to scrub or `pnpm render --height 2160` for the MP4. After changing the font or the text, run `pnpm glyphs`.

## License

Code is MIT. The font files in `public/`, `app/` and `font/sources/` are under the SIL Open Font License 1.1, see `font/OFL.txt`. Not affiliated with Vercel.
