# geist-markdown

A font that parses and lays out markdown, with the few lines of JavaScript that browsers need to use it. Headings, lists, tables, code colors and line breaks are OpenType rules. [Site and playground](https://geist-markdown.vercel.app), [how it works](https://github.com/Itsnotaka/geist-markdown).

The script puts raw markdown in the page as text. It does not parse it: it only replaces characters that would keep a browser from shaping the text as one run, and cuts long documents at empty lines, so that the browser shapes what is near the screen and what changed.

The font is a 144 KB WOFF2. There are no dependencies.

Not on npm yet. Install it from GitHub, with pnpm:

```sh
pnpm add "github:Itsnotaka/geist-markdown#path:/package"
```

## HTML

```html
<link rel="stylesheet" href="./node_modules/geist-markdown/style.css">
<script type="importmap">
  { "imports": {
    "geist-markdown": "./node_modules/geist-markdown/index.js",
    "geist-markdown/element": "./node_modules/geist-markdown/element.js"
  } }
</script>

<div class="markdown-box"><div class="markdown" id="out"></div></div>
<script type="module">
  import { render } from 'geist-markdown'
  render(document.getElementById('out'), '# Hello')
</script>
```

Or the custom element, with the markdown as its content (write `<` and `&` as `&lt;` and `&amp;`) or in the `text` attribute or property:

```html
<script type="module">import 'geist-markdown/element'</script>
<geist-markdown>
# Hello
</geist-markdown>
```

Its other attributes are `streaming`, `size`, `palette` and `eager`, which is `lazy: false` below.

## Vite

```js
import { render } from 'geist-markdown'
import 'geist-markdown/style.css'

render(document.querySelector('.markdown'), md)      // inside an element with the class markdown-box
```

Call `render` again with new text. It only touches the pieces that changed.

## React

```jsx
import { Markdown } from 'geist-markdown/react'
import 'geist-markdown/style.css'

<Markdown>{md}</Markdown>
<Markdown text={reply} streaming={!done} size={14} palette="dark" className="reply" />
```

`streaming` draws a caret, and closes bold, code or links that are still open. `className`, `style`, `ref` and other attributes go to the outer element. React 18 and 19. Vite may warn that it ignores `'use client'`, which is fine.

## Next.js

Import `geist-markdown/style.css` in the layout. The component is the same.

- In a server component, `geist-markdown/react` is plain HTML with no JavaScript for the client. Text can still change with a navigation or a refresh.
- In a client component, for text that changes in the browser. The server sends the same HTML, and the client takes it over without building it again.

Both work with `output: 'export'`.

## Vue, Svelte

Use the element. In Vue, set `isCustomElement: tag => tag === 'geist-markdown'` in the compiler options.

```html
<geist-markdown :text="reply" :streaming="!done" />       <!-- Vue -->
<geist-markdown text={reply} streaming={!done}></geist-markdown>       <!-- Svelte -->
```

## Any server

```js
import { html } from 'geist-markdown'
`<div class="markdown-box"><div class="markdown">${html(md)}</div></div>`
```

`html` escapes the text. Add no whitespace around it, which the page would show. The result needs no script. To have pieces at their exact place, which is less than a pixel away, or to change the text later, call `render(el)` or `render(el, md)` in the browser.

## Style

```css
.markdown { --size: 15px; font-palette: dark; }
```

The font has the palettes `light` and `dark`. For your own colors, use `@font-palette-values` with `font-family: "Geist Markdown Document"`. Leave `line-height` alone. If you load the font yourself, set `--font-markdown` to its family name.

## API

| | |
| --- | --- |
| `render(el, md, { lazy, webkit })` | Draws or updates a document. |
| `render(el)` | Takes over pieces from `html()` as they are. |
| `html(md, { lazy, webkit })` | The pieces as an HTML string. |
| `align(el)` | Moves pieces to their exact place now. It happens by itself before the next paint. |
| `flat(md, webkit)` | The text for one text node, or for another text engine. |
| `isWebKit()` | Whether `flat` needs its second argument here. |
| `split(md)`, `shaped(piece, index, webkit)` | The pieces, and the text in each. |

`lazy` is on by default. Pieces get `content-visibility: auto`, so the browser shapes them when they come near the screen. Find in page and screen readers still have all of the text, and printing shows all of it. Until a piece has been near the screen its height is a guess, usually within 10 to 20%, so `offsetHeight` right after `render` is a guess too. With `lazy: false` the whole document is laid out at once.

## Limits

- A list or a code fence is one piece, however long, and each token added to it shapes all of it again.
- In static HTML without a script, Safari may shift the text a little when you scroll up into a part it has not drawn yet. `render` prevents that.
- In static HTML, Safari cuts off code lines and tables at the edge of the box. Elsewhere they run past it, and never scroll.
- A link to a place far down can land up to about 90 px off in Firefox and Safari, when what is around it was still a guess.
- Text from a server has non-breaking hyphens and box-drawing characters for `-`, `|` and dashes in every browser, which shows when someone copies it. `render` only uses them in Safari.
- The font needs `font-palette`, `content-visibility` and division of lengths in `calc()`.
- What the font itself does not support is in the [main README](https://github.com/Itsnotaka/geist-markdown#limits).

## React Native

React Native cannot draw the font by itself. [geist-mono-highlight-expo](https://github.com/EvanBacon/geist-mono-highlight-expo) can, with HarfBuzz:

```jsx
import { flat } from 'geist-markdown'
import { loadFont, OpenTypeText } from 'expo-geist-mono-highlight'

await loadFont('GeistMarkdown', require('geist-markdown/geist-markdown.woff2'))
<OpenTypeText value={flat(md)} fontFamily="GeistMarkdown" fontSize={15} fontPalette="dark"
  writingMode="vertical-lr" textOrientation="sideways" fontVariationSettings={`"MEAS" ${width / 15}`} />
```

Checked: Metro bundles this package and the font (add `woff2` to `resolver.assetExts`), Hermes compiles it, and `flat` gives the text that the example app of that module makes itself. Only read, not run: the module on a device. `MEAS` is the width in ems, from 12 to 64. The font in this package has no line mode, which is `MEAS` 0. Use the element or `render` on the web only.

## License

The code is MIT, the font is under the SIL Open Font License 1.1.
