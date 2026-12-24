# Benchmarks

These benchmarks compare Geist Markdown with markdown rendered to HTML by `marked` and colored by a code highlighter:
`@pierre/highlights`, highlight.js or Shiki. They measure what a page costs to load, and what it costs to change its text.

## Run

```sh
node bench/run.mjs                    # everything, into public/benchmark.json
node bench/run.mjs --quick            # few samples, to see that it works
node bench/run.mjs --only load        # or work, or react
node bench/run.mjs --browser webkit   # or chromium, or firefox. LOAD needs chromium
node bench/run.mjs --samples 20       # of each page in LOAD, 10 by default
node bench/run.mjs --shell            # Playwright's headless shell in place of Chrome, if something ends Chrome
node bench/run.mjs --out /tmp/a.json
```

Run one at a time: they share `bench/out`, and would slow each other down. Use a quiet machine on mains power. The report
holds the load average before and after, so a run on a busy machine can be told from a quiet one. Screenshots of every
page are in `bench/out/shots`.

The runner stops with an error, and writes nothing, if a page throws, if a page makes no progress for a minute, or if a
document is not really there. Before it times a page it checks the text, the headings, tables and code blocks, that the web
font has loaded, and that the first screen has dark and colored pixels.

## The document

`app/bench/corpus.js` writes the kind of answer a coding assistant gives: headings, prose, lists, tables, quotes, and
TypeScript, SQL and diffs in fences, about half of it code. Its sentences and code are random, so they compress and
are remembered about as well as real ones. All contenders get the same text in a column of 640 px.

**Complete** and **lazy** layout are separate everywhere. Complete: the browser lays out the whole document. Lazy: only what
is near the screen, through `content-visibility: auto`. The font's package does that by default. The HTML contenders get it
on their top-level blocks. Never compare a complete number with a lazy one.

## LOAD

Four apps show the document with each contender, one production build for each, so a page downloads its own contender only.

| App | |
| --- | --- |
| `html` | No framework and no script. The document was highlighted ahead of time. |
| `vite` | Plain JavaScript. The page fetches the markdown and renders it in the browser. |
| `react` | The same with React: a component with the markdown in its state. |
| `next` | Next.js with `output: 'export'`. A server component renders the document, so no highlighter goes to the client. |

- `done`: the time from navigation to the frame that shows the document, on the screen, so with paint and rasterization.
  A script that the runner adds to every page asks before each frame whether the end of the document is there and its font
  has loaded. It adds a dot to the first such frame, and Element Timing reports when that frame was presented.
  Lazy pages are done when the document is there and the first screen is painted.
- `first`: the same for the first frame with text that can be read.
- `fcp`: the browser's first contentful paint. Do not use it to compare. Chromium counts text that is still invisible
  because its font is loading, so it flatters the font.
- `main`: CPU time of the main thread from a trace, until it is idle after loading, so with hydration. The time of a nested
  event counts for that event only: a layout that a script forces is layout. `parse` is HTML, `other` the rest.
- `bytes`: as transferred, headers included. `nodes`: DOM nodes. `heap`: JavaScript heap after a garbage collection.

`fast` has no limits. `slow` is what DevTools calls Fast 4G (9 Mbps, 165 ms), with the CPU slowed down 4 times.
Every sample has a new browser context. Every round has a new browser, which loads a page before it counts.

## WORK

One page without a framework, in Chromium, Firefox and WebKit. `marked` without a highlighter runs too, to show what the
highlighters add. The website runs the same code, `app/bench/work.js`, in a visitor's browser.

- `mount`: a new document in an empty element.
- `edit`: one word typed into a document that is there. In a lazy document, on its first screen.
- `stream`: text that arrives 20 characters at a time. `median` and `p95` are for one piece among the last 50, `total` is the
  sum from the first character to the last.

The clock starts at the beginning of a frame, before the new text, and stops when that frame has its layout and is about to
be painted. That includes what a contender does in its own `ResizeObserver`. Painting is not included. No text is used
twice: every document has other names and numbers, and every edit types another word. Browsers do keep the shapes of single
words, as they do on any page, and that helps the HTML contenders, whose words repeat.

## REACT

`edit` and `stream` in the components of the `react` app, from `setState` in `flushSync` to finished layout.

## Sampling

The method is that of [Pierre's benchmark](https://github.com/pierrecomputer/pierre/tree/main/packages/highlights/benchmark):
each case warms up, then the contenders take turns, a different one first in each round, for a minimum number of samples and
a minimum time. Tables show the median and p95, the time at or below which 95% of the samples fall. With fewer than 20
samples p95 is the slowest one. The whole stream of 50,000 characters runs once.

## Where it is fair

- The highlighters load only the three languages and one theme that the document needs, as their documentation recommends. Shiki's
  grammars are precompiled.
- After an edit, the HTML contenders replace only the blocks that changed (`app/bench/blocks.js`), and never highlight the
  same code twice. In React each block is a memoized component. Setting all of `innerHTML` again is common, and slower.
- Everything a page is sure to need is preloaded: the font, the markdown, and the module that Pierre's core imports late.
- The HTML contenders use system fonts and download none. A page that wants Geist would pay for its files too.

## Where it is not

- The font does not do CommonMark. `marked` parses all of it, including much that this document does not use.
- The font's links cannot be clicked, its text copies with substitutes, and it lays out Latin text only.
- Highlighters differ. Shiki has the grammars of VS Code. The font colors code by a few rules.
- The memory of glyphs and layout is not in the JavaScript heap, and is not measured. Neither is scrolling, which is when a
  lazy document pays for the rest.
- The server is on the same machine and speaks HTTP/1.1. The slow network has no packet loss and no slow start.
- Slowing down the CPU is not the same as a phone. Playwright's WebKit is not Safari.
