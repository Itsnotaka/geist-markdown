# Geist Markdown

An experimental OpenType font that parses and lays out markdown. The page holds the raw markdown in one text node. Headings, emphasis, lists, tables, code highlighting, line breaks and page height all come from the font's GSUB, GPOS and COLR tables. No Wasm, and no JavaScript that knows what markdown is.

It follows [Geist Mono Highlight](https://geist-mono-highlight.vercel.app) by Shu Ding, which does this for syntax highlighting. Outlines are Geist and Geist Mono.

The website in `app/` is a playground:

- **Font off** shows the same text node in a normal font.
- **Inspect** shapes that text node with HarfBuzz and draws the resulting glyph boxes over what the browser painted. If the two agree, the boxes sit on the letters and the heights match. Click a letter, or move the caret in the source, to see its symbol after every pass, with the state below it.
- **Run in this browser** times the font against `marked` with three highlighters, on the visitor's device.

## Use

[`package/`](package) has everything for plain HTML, Vite, React, Next.js, and a custom element for the rest. It is not on npm yet:

```sh
pnpm add "github:Itsnotaka/geist-markdown#path:/package"
```

```jsx
import { Markdown } from 'geist-markdown/react'
import 'geist-markdown/style.css'

<Markdown text={reply} streaming={!done} />
```

It cuts the text into pieces at empty lines where the font starts afresh, so the browser shapes only what is on the screen and what changed. The font still does the parsing. Without the package, this is all there is to it:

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
@supports (-moz-appearance: none) {
  .markdown { text-shadow: none; }         /* Firefox does not need it, and it is slow there */
}
```

```js
el.textContent = '\u240a' + md.replaceAll('\n', '\u240a').replaceAll(' ', '\u00a0')
```

Browsers shape each line separately, so line feeds have to become `U+240A` for the font to see the whole document. Emoji, texts of up to 32 characters in Firefox, and Safari need a few more substitutions. `package/flat.js` has them all.

### Streaming

End unfinished text with `▍` (`U+258D`). The font draws it as a caret and closes any bold, italic, code or link that is still open, so a reply does not show raw markers while it arrives. Leave it out once the text is complete.

```js
el.textContent = flat(reply + (done ? '' : '\u258d'), isWebKit())
```

### Themes

`public/themes.css` has two palettes, `--github-light-default` and `--github-dark-default`:

```css
.markdown { font-palette: --github-light-default; }
```

`python3 font/theme.py theme.json` makes one from any Zed theme, such as the 75 in [`@pierre/highlights`](https://github.com/pierrecomputer/pierre/tree/main/packages/highlights/themes).

`MEAS` is the line length in ems, from 12 to 64. At 0, the default, the font works one line at a time with normal horizontal text. That mode needs no script and runs in a `<textarea>` or a native text view, but nothing carries over between lines: no code blocks, no aligned columns.

## How it works

**Parsing.** `font/parser.py` is twelve small state machines. `font/fst.py` compiles them to nine passes of one or two lookups each. Every sign and every word gets an invisible glyph, its symbol, and a word shares one with the space before it. After each pass a symbol stands for what the text is and for the state at that point. A chained substitution can see glyphs it has already replaced, so state moves left to right. Reverse chained substitution (type 8) moves it right to left, which is how `**` finds out whether it is ever closed.

**Speed.** A shaper spends its time on the glyphs a lookup stops at. So a symbol that does the usual thing keeps its glyph, which then stands for something else than before, and only the unusual ones are replaced. `font/sources/sample.md` is the text that decides what is usual. It has no effect on the result.

**Line breaking.** A glyph after each word adds up the widths of its letters, two at a time. The next pass runs left to right with "units left on this line" as its state, in steps of about 1/10 em, and looks at words, not characters. `MEAS` picks the starting value through feature variations.

**Tables.** A cell is measured like a word, and its width goes onto the pipe that ends it. For each column, one pass carries the maximum down and another carries it back up.

**Position.** Every glyph is a mark attached to the glyph before it. There are no absolute coordinates, so there is no limit on rows.

**Height.** Glyphs are stored rotated a quarter turn and set as sideways vertical text. The run's length is then the document's height, and only line starts have an advance, so CSS sizes the box.

## Supported

Headings 1 to 6 (4 to 6 look the same), paragraphs with soft breaks, bold, italic, strikethrough, inline code, links, escapes, bulleted, numbered and task lists to three levels, quotes, fenced code, diffs, tables, rules, 69 emoji.

## Limits

- Links are drawn but cannot be clicked. Images show their alt text.
- Not CommonMark. Missing: setext headings, indented code, nested quotes, lists or headings inside quotes, multi-backtick code spans, reference links, HTML, hard breaks, table alignment.
- Latin text only. Other scripts fall back to another font and are not laid out.
- `font/sources/NotoEmoji.ttf` has 69 emoji, drawn in one color. The rest share a placeholder.
- Tables and code lines do not wrap. Tables have at most 7 columns.
- Copied text contains the substituted characters, so emoji are lost. Selection covers whole lines.
- Assistive technology reads the raw markdown, without the emoji.
- Code is highlighted by rules, picked by the language on the fence: C-like languages, Rust, Python-like languages, SQL, CSS and diffs. Anything else gets one general set.
- In Safari, a `<textarea>` using line mode has slightly wide gaps after list markers.
- In Chrome, line mode needs `white-space: pre` for nested lists.

## Benchmark

The font against the usual way: `marked` writes HTML and a highlighter colors the code. `pnpm bench` measures both in plain HTML, Vite, React and Next.js, by the method of [Pierre's benchmark](https://github.com/pierrecomputer/pierre/tree/main/packages/highlights/benchmark). [`bench/README.md`](bench/README.md) says what is measured, and where it is fair and where not. The website shows all of it, from `public/benchmark.json`.

Medians in milliseconds, recorded on an Apple M4 Pro on battery power, in Playwright's browsers. The numbers in the first column are the length in characters. Every contender may skip what is off the screen, and replaces only what changed.

From new text to finished layout:

| | Geist Markdown | marked + Pierre | marked + highlight.js | marked + Shiki |
| --- | --- | --- | --- | --- |
| New document, 5,000, Chrome | 7.7 | 4.1 | 5.3 | 7.2 |
| New document, 5,000, Firefox | 3.2 | 2.7 | 3.2 | 5.0 |
| New document, 5,000, WebKit | 10 | 9.2 | 11 | 12 |
| New document, 50,000, Chrome | 5.6 | 7.0 | 11 | 18 |
| New document, 50,000, Firefox | 5.5 | 19 | 23 | 32 |
| New document, 50,000, WebKit | 9.1 | 21 | 24 | 34 |
| Next token, 5,000, Chrome | 0.9 | 1.5 | 1.3 | 1.3 |
| Next token, 5,000, Firefox | 0.3 | 0.4 | 0.4 | 0.4 |
| Next token, 5,000, WebKit | 1.1 | 2.5 | 3.0 | 2.3 |
| Next token, 50,000, Chrome | 1.5 | 3.2 | 3.1 | 2.7 |
| Next token, 50,000, Firefox | 0.5 | 1.6 | 1.6 | 1.7 |
| Next token, 50,000, WebKit | 1.4 | 4.7 | 4.8 | 4.2 |

From opening a page to the painted document, in Chrome with a CPU slowed down 4 times and Fast 4G:

| | Geist Markdown | marked + Pierre | marked + highlight.js | marked + Shiki |
| --- | --- | --- | --- | --- |
| HTML, 5,000 | 622 | 466 | 469 | 464 |
| HTML, 50,000 | 616 | 482 | 476 | 477 |
| Vite, 5,000 | 616 | 612 | 609 | 960 |
| Vite, 50,000 | 621 | 659 | 690 | 1,085 |
| React, 5,000 | 665 | 682 | 698 | 1,058 |
| React, 50,000 | 697 | 762 | 788 | 1,197 |
| Next.js, 5,000 | 724 | 459 | 458 | 460 |
| Next.js, 50,000 | 731 | 487 | 490 | 489 |

- **It wins** when text arrives or changes in a long document, and on new long documents.
- **It is about even** in short documents, where a token takes a millisecond or two either way. A new short document takes up to twice as long as with the fastest highlighter in Chrome.
- **It loses** the first visit wherever the HTML is made ahead of time, because the browser has to load 144 KB of font. The HTML contenders use system fonts here. It also loses when the whole document has to be laid out at once:

| | Geist Markdown | marked + Pierre | marked + highlight.js | marked + Shiki |
| --- | --- | --- | --- | --- |
| New document, 5,000, Chrome | 8.4 | 4.7 | 6.0 | 7.8 |
| New document, 5,000, Firefox | 4.3 | 2.4 | 2.8 | 4.6 |
| New document, 5,000, WebKit | 18 | 6.6 | 9.8 | 13 |
| New document, 50,000, Chrome | 35 | 16 | 19 | 27 |
| New document, 50,000, Firefox | 39 | 17 | 21 | 30 |
| New document, 50,000, WebKit | 94 | 30 | 31 | 44 |

### Against the first version

A new document of 50,000 characters, from new text to finished layout. Before: one text node, with the font of commit `11287b6`. Taken in turns in one page, medians of 13:

| | Before | Now, whole document | Now, first screen |
| --- | --- | --- | --- |
| Chrome | 236 | 35 | 5.6 |
| Firefox | 144 | 37 | 5.2 |
| WebKit | 2,340 | 93 | 7.7 |

## Build

```sh
pnpm install
pnpm build    # the website, into out/
pnpm font     # rebuild the fonts, needs uv: the full one in public/, and a smaller one without line mode for the website
pnpm test     # font against parser on 3,000 random documents, code colors, line wrapping, the package against one text node in three browsers
pnpm bench    # the benchmark, into public/benchmark.json, see bench/README.md
```

## Film

`film/` and `film-2/` (streaming, emoji, diffs and themes) hold 10 second films about the font, made in code. The site does not host the videos. Each is a separate project: `pnpm install` there, then `pnpm dev` to scrub or `pnpm render --height 2160` for the MP4. After changing the font or the text, run `pnpm glyphs`.

## License

Code is MIT. The font files in `public/`, `package/` and `font/sources/` are under the SIL Open Font License 1.1, see `font/OFL.txt`. Not affiliated with Vercel.
