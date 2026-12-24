// Is the document really on the page? A font that did not load, or a highlighter that threw, is fast.
// Looks at the DOM and at the pixels of the first screen, and throws if anything is missing.
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

const words = text => text.replace(/[^a-z0-9]/gi, '')

export async function check(page, { id, className }, md, shot) {
  const png = await page.screenshot()
  await mkdir(dirname(shot), { recursive: true })
  await writeFile(shot, png)
  const seen = await page.evaluate(async ({ id, selector, png }) => {
    const el = document.querySelector(selector)
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob())
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
    context.drawImage(bitmap, 0, 0)
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height)
    let dark = 0, colored = 0
    for (let i = 0; i < data.length; i += 4) {
      const most = Math.max(data[i], data[i + 1], data[i + 2]), least = Math.min(data[i], data[i + 1], data[i + 2])
      if (most < 100) dark++
      if (most - least > 80) colored++
    }
    const family = getComputedStyle(el).fontFamily.split(',')[0].replaceAll('"', '')
    const count = selector => el.querySelectorAll(selector).length
    return {
      dark: dark / devicePixelRatio ** 2, colored: colored / devicePixelRatio ** 2,
      height: el.getBoundingClientRect().height, width: el.getBoundingClientRect().width,
      text: id === 'font' ? el.textContent : [...el.querySelectorAll('pre')].map(pre => pre.textContent).join(''),
      font: [...document.fonts].some(face => face.family.replaceAll('"', '') === family && face.status === 'loaded'),
      headings: count('h1, h2'), blocks: count('pre'), tables: count('table'),
      wrapped: [...el.querySelectorAll('pre')].filter(pre => getComputedStyle(pre.firstChild).textWrapMode === 'wrap').length,
      colors: new Set([...el.querySelectorAll('pre span')].map(span => getComputedStyle(span).color)).size,
    }
  }, { id, selector: `.${className}`, png: png.toString('base64') })

  const { text, ...rest } = seen, count = pattern => [...md.matchAll(pattern)].length
  // the font shows the markdown itself, the others at least all of the code
  const expected = id === 'font' ? md : [...md.matchAll(/^```\w+\n([^]*?)(?:^```|$(?![^]))/gm)].map(match => match[1]).join('')
  const wrong = [
    seen.width === 640 || 'the column is not 640 px wide',
    seen.height > md.length * .2 && seen.height < md.length * 1.2 || 'the height is not that of the document',
    seen.dark > 2000 || 'no text on the first screen',
    seen.colored > 300 || id === 'marked' || 'no colors on the first screen',
    words(text) === words(expected) || 'text is missing',
    ...id === 'font' ? [seen.font || 'the font did not load'] : [
      seen.headings === count(/^##? /gm) || 'headings are missing',
      seen.blocks === Math.ceil(count(/^```/gm) / 2) || 'code blocks are missing',
      seen.tables === count(/^\| --- /gm) || 'tables are missing',
      seen.wrapped === 0 || 'code wraps',
      seen.colors > 3 || id === 'marked' || 'the code has no colors',
    ],
  ].filter(problem => problem !== true)
  if (wrong.length) throw Error(`${id}: ${wrong.join(', ')}. See ${shot} ${JSON.stringify(rest)}`)
  return seen
}
