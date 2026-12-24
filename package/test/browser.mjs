// The package in the three browsers: node package/test/browser.mjs [chromium|firefox|webkit]
// FONT=file.woff2 tries another build of the font.
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as browsers from 'playwright'
import { createServer } from 'vite'

const tests = {
  'lazy: false draws what one text node draws': async page => {
    const md = 'A dash \u2014 or \u2013 two, 1\u20132, \ud83d\ude80 \u201cquotes\u201d\u2026 a-b (c) [d](e)!\n\n' + await page.evaluate(() => corpus(4000))
    await page.evaluate(md => { one(md) }, md)
    const whole = await shoot(page)
    for (const from of ['render', 'html']) {
      await page.evaluate(async ([md, from]) => {
        const el = place(from === 'html' ? html(md, { lazy: false }) : '')
        render(el, md, { lazy: false })
        await frames(3)
      }, [md, from])
      await alike(page, whole, await shoot(page), from)
    }
  },

  'lazy draws the same on the screen, wherever that is': async page => {
    const at = [0, 900, 2100, 0]
    const shots = async () => {
      const list = []
      for (const y of at) {
        await page.evaluate(async y => { scrollTo(0, y); await frames(6) }, y)
        list.push(await page.screenshot())
      }
      return list
    }
    await page.evaluate(() => { one(corpus(4000)) })
    const whole = await shots()
    await page.evaluate(async () => { render(place(), corpus(4000)); for (let y = 0; y < 4000; y += 300) { scrollTo(0, y); await frames(3) } })
    for (const [i, shot] of (await shots()).entries()) await alike(page, whole[i], shot, `at ${at[i]}`)
  },

  'lazy only shapes what is near the screen': async page => {
    const { shown, pieces, guess, real, found } = await page.evaluate(async () => {
      let shown = 0
      document.addEventListener('contentvisibilityautostatechange', e => { shown += !e.skipped }, true)
      const md = corpus(50000), el = place()
      render(el, md)
      await frames(4)
      const guess = el.offsetHeight, pieces = el.children.length
      const all = el.textContent.length >= md.length
      render(place(), md, { lazy: false })
      return { shown, pieces, guess, found: all, real: document.querySelector('.markdown').offsetHeight }
    })
    assert(found, 'the whole text is in the page')
    assert(shown > 0 && shown < pieces / 5, `${shown} of ${pieces} pieces shaped`)
    assert(Math.abs(guess / real - 1) < .2, `height ${guess}, really ${real}`)
  },

  'scrolling up from the middle holds the text in place': async page => {
    const { worst, errors } = await page.evaluate(async () => {
      let errors = 0
      const count = () => errors++
      addEventListener('error', count)
      const el = place()
      render(el, corpus(50000))
      await frames(3)
      scrollTo(0, 15000)
      await frames(40)
      let at, from, worst = 0
      for (let i = 0; i < 120; i++) {
        if (!at || from > 600) from = await painted(at = [...el.children].find(piece => piece.getBoundingClientRect().top > 50))
        const before = scrollY
        scrollBy(0, -50)
        const want = from + before - scrollY
        from = await painted(at)
        worst = Math.max(worst, Math.abs(from - want))
      }
      removeEventListener('error', count)
      return { worst, errors }
    })
    assert(worst < 1.5, `the text moved ${worst} px`)
    assert.equal(errors, 0)
  },

  'an edit or a token only touches its piece': async page => {
    const result = await page.evaluate(async () => {
      const md = corpus(20000), el = place(), changed = []
      render(el, md)
      await frames(2)
      const touched = after => {
        const before = [...el.children].map(piece => piece.firstChild)
        render(el, after)
        return [...el.children].filter((piece, i) => !before.includes(piece.firstChild)).length
      }
      const at = md.indexOf('Keep it for', 9000)
      changed.push(touched(md.slice(0, at) + 'word ' + md.slice(at)))
      changed.push(touched(md), touched(md + ' more'), touched(md + ' more\n\nand'), touched(md + ' more\n\nand on'), touched(md + ' more\n\nand on'))
      return changed
    })
    assert.deepEqual(result.map(n => n <= 2), result.map(() => true), `${result}`)
    assert.equal(result.at(-1), 0)
  },

  'every state of a stream is what a fresh render gives': async page => {
    const wrong = await page.evaluate(async () => {
      const md = corpus(3000) + '\n\n1. one\n\n2. two\n\n```\na\n\nb\n```\n\nend', el = place(), wrong = []
      for (let i = 0; i < md.length; i += 7) {
        const now = md.slice(0, i) + '\u258d', fresh = document.createElement('div')
        render(el, now)
        render(fresh, now)
        if ([...el.children].map(p => p.textContent).join('|') !== [...fresh.children].map(p => p.textContent).join('|')) wrong.push(i)
      }
      render(el, md, { lazy: false })
      await frames(2)
      const height = el.getBoundingClientRect().height
      return [wrong.length, Math.abs(height - one(md)) < 1]
    })
    assert.deepEqual(wrong, [0, true])
  },

  'the end is where a script scrolls to while text arrives': async page => {
    const gaps = await page.evaluate(async () => {
      const md = corpus(6000), el = place(), gaps = []
      render(el, md.slice(0, 4000))
      await frames(3)
      for (let i = 4000; i < 6000; i += 40) {
        render(el, md.slice(0, i))
        scrollTo(0, 1e6)
        await frames(1)
        gaps.push(Math.abs(el.getBoundingClientRect().bottom - innerHeight))
      }
      return gaps
    })
    // A new piece can start in one frame with a guess for the one before it.
    assert(gaps.filter(gap => gap > 2).length < gaps.length / 5, `${gaps.map(Math.round)}`)
  },

  'takes over the HTML of a server': async page => {
    const result = await page.evaluate(async () => {
      const md = '<b>&amp; "x" \u2014 a-b|c\n\n' + corpus(5000), el = place(html(md)), before = [...el.children]
      const texts = before.map(piece => piece.firstChild)
      render(el, md)
      const kept = before.every((piece, i) => piece === el.children[i] && piece.firstChild === texts[i])
      const at = md.indexOf('Keep it')
      render(el, md.slice(0, at) + 'x' + md.slice(at))
      const touched = before.filter((piece, i) => piece.firstChild !== texts[i]).length
      return { kept, touched, tags: el.querySelectorAll('b').length, gone: before.filter(piece => !piece.isConnected).length }
    })
    assert.deepEqual(result, { kept: true, touched: 1, tags: 0, gone: 0 })
  },

  'a new width, font size or a hidden box': async page => {
    for (const lazy of [false, true]) {
      const off = await page.evaluate(async lazy => {
        const md = corpus(2500), el = place(), off = []
        render(el, md, { lazy })
        const check = async width => {
          el.parentNode.style.width = width + 'px'
          for (let y = 0; y < 4000; y += 400) { scrollTo(0, y); await frames(2) }
          scrollTo(0, 0)
          await frames(4)
          const step = parseFloat(getComputedStyle(el).fontSize) / 20, top = el.getBoundingClientRect().top
          // each piece starts at a multiple of .05 em: the sum of the real heights above it
          let steps = 0
          for (const piece of el.children) {
            const rect = piece.getBoundingClientRect()
            off.push(Math.abs(rect.top - top - steps * step))
            steps += Math.round(rect.height / step)
          }
        }
        await check(500)
        el.parentNode.style.display = 'none'
        await frames(2)
        el.parentNode.style.display = ''
        await check(333)
        el.style.setProperty('--size', '13px')
        await check(420)
        return Math.max(...off)
      }, lazy)
      assert(off < .02, `lazy: ${lazy}, ${off} px off`)
    }
  },

  'printing shows everything': async (page, name) => {
    await page.evaluate(async () => { render(place(), corpus(8000)); await frames(2) })
    await page.emulateMedia({ media: 'print' })
    const lazy = await page.evaluate(async () => { await frames(2); return [...document.querySelectorAll('.markdown > div')].filter(piece => getComputedStyle(piece).contentVisibility !== 'visible').length })
    await page.emulateMedia({ media: null })
    assert.equal(lazy, 0)
  },

  'React: strict mode, streaming, unmounting': async page => {
    const result = await page.evaluate(async () => {
      document.body.innerHTML = '<main></main>'
      const root = createRoot(document.querySelector('main')), ref = { current: null }
      const show = props => flushSync(() => root.render(createElement(StrictMode, null, createElement(Markdown, { ref, className: 'mine', id: 'x', size: 20, palette: 'dark', ...props }))))
      const md = corpus(3000), out = []
      for (let i = 100; i < md.length; i += 50) show({ children: md.slice(0, i), streaming: true })
      show({ text: md })
      const el = document.querySelector('.markdown'), fresh = document.createElement('div')
      render(fresh, md)
      out.push(ref.current.className, ref.current.id, getComputedStyle(el).fontSize, getComputedStyle(el).fontPalette, el.textContent === fresh.textContent)
      root.unmount()
      out.push(document.querySelector('main').childNodes.length)
      await frames(2)
      return out
    })
    assert.deepEqual(result, ['markdown-box mine', 'x', '20px', 'dark', true, 0])
  },

  'React: hydration keeps the pieces of the server': async page => {
    const result = await page.evaluate(async () => {
      const md = corpus(3000) + ' \u2014 "a" <b> & \ud83d\ude80', errors = []
      document.body.innerHTML = `<main>${renderToString(createElement(Markdown, { text: md }))}</main>`
      const el = document.querySelector('.markdown'), before = [...el.children], texts = before.map(piece => piece.firstChild)
      const log = console.error
      console.error = (...args) => errors.push(String(args[0]))
      let root
      flushSync(() => { root = hydrateRoot(document.querySelector('main'), createElement(Markdown, { text: md }), { onRecoverableError: e => errors.push(e.message) }) })
      await frames(5)
      const kept = before.length > 5 && before.every((piece, i) => piece === el.children[i] && piece.firstChild === texts[i])
      flushSync(() => root.render(createElement(Markdown, { text: md + ' more' })))
      const last = el.lastChild.textContent.replaceAll('\u202f', '').endsWith('more')
      console.error = log
      return { errors, kept, last, same: renderToString(server.Markdown({ text: md })) === renderToString(createElement(Markdown, { text: md })) }
    })
    assert.deepEqual(result, { errors: [], kept: true, last: true, same: true })
  },

  '<geist-markdown>': async page => {
    const result = await page.evaluate(async () => {
      const md = corpus(1500), out = []
      const drawn = md => { const el = document.createElement('div'); render(el, md); return el.textContent }
      const make = html => { document.body.innerHTML = html; return document.querySelector('geist-markdown') }
      const inner = el => el.querySelector('.markdown')
      const escaped = document.createElement('p')
      escaped.textContent = md
      let el = make(`<geist-markdown size="14" palette="dark">\n${escaped.innerHTML}\n</geist-markdown>`)
      out.push(inner(el).textContent === drawn(md), getComputedStyle(inner(el)).fontSize, getComputedStyle(inner(el)).fontPalette)
      el.streaming = true
      out.push(inner(el).textContent === drawn(md + '\u258d'))
      el.setAttribute('text', '# Hi')
      el.removeAttribute('streaming')
      out.push(inner(el).textContent === drawn('# Hi'))
      el = make(`<geist-markdown><div class="markdown">${html(md)}</div></geist-markdown>`)
      const texts = [...inner(el).children].map(piece => piece.firstChild)
      await frames(3)
      el.text = md
      out.push([...inner(el).children].every((piece, i) => piece.firstChild === texts[i]), el.text === md)
      // as frameworks do: the property first, the document later
      el = document.createElement('geist-markdown')
      el.text = 'later'
      document.body.append(el)
      out.push(inner(el).textContent === drawn('later'))
      return out
    })
    assert.deepEqual(result, [true, '14px', 'dark', true, true, true, true, true])
  },
}

const shoot = async page => (await page.evaluate(() => frames(3)), page.screenshot({ fullPage: true }))

// Chromium and WebKit are exact, up to rounding of colors. Firefox draws letters at quarter pixels, of which a piece
// can get another one, so there only allow for differences no further than the edges of letters.
async function alike(page, want, got, what) {
  const { share, sizes } = await page.evaluate(async shots => {
    const [a, b] = await Promise.all(shots.map(async shot => {
      const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + shot)).blob())
      const context = new OffscreenCanvas(image.width, image.height).getContext('2d')
      context.drawImage(image, 0, 0)
      return context.getImageData(0, 0, image.width, image.height)
    }))
    let sum = 0
    for (let i = 0; i < a.data.length; i++) if (Math.abs(a.data[i] - b.data[i]) > 16) sum++
    return { share: sum / a.data.length, sizes: [a.height, b.height] }
  }, [want, got].map(shot => shot.toString('base64')))
  assert(Math.abs(sizes[0] - sizes[1]) <= 1, `${what}: height ${sizes}`)
  assert(share <= (page.context().browser().browserType().name() === 'firefox' ? .03 : 0), `${what}: ${(share * 100).toFixed(3)}% differs`)
}

const here = fileURLToPath(new URL('.', import.meta.url))
const vite = await createServer({
  configFile: false, root: here, logLevel: 'error', cacheDir: join(tmpdir(), 'geist-markdown-test'),
  server: { fs: { allow: [join(here, '../..')] } },
  optimizeDeps: { include: ['react', 'react-dom', 'react-dom/client', 'react-dom/server.browser'], exclude: ['geist-markdown'] },
})
await vite.listen()
const only = process.argv[2]
for (const name of only ? [only] : ['chromium', 'firefox', 'webkit']) {
  const browser = await browsers[name].launch()
  for (const [title, test] of Object.entries(tests)) {
    const page = await browser.newPage({ viewport: { width: 1000, height: 800 } })
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    if (process.env.FONT) await page.route('**/*.woff2', route => route.fulfill({ path: process.env.FONT }))
    try {
      await page.goto(vite.resolvedUrls.local[0])
      await page.waitForFunction(() => window.ready)
      await test(page, name)
      assert.deepEqual(errors, [])
      console.log(`${name}: ok      ${title}`)
    } catch (e) {
      process.exitCode = 1
      console.log(`${name}: FAILED  ${title}\n  ${e.message.split('\n').slice(0, 12).join('\n  ')} ${errors}`)
    }
    await page.close()
  }
  await browser.close()
}
await vite.close()
process.exit()
