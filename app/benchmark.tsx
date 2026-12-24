'use client'

import { useEffect, useState, type ReactNode } from 'react'
import type { Recorded } from './recorded'

const frameworks = { html: 'HTML', vite: 'Vite', react: 'React', next: 'Next.js' }
const kinds = { mount: 'New document', edit: 'One edit', stream: 'Next token' }
const sizes = { 5000: '5,000 characters', 50000: '50,000 characters' }
const layouts = { lazy: 'First screen', complete: 'Whole document' }
const devices = { fast: 'Laptop', slow: 'Phone on 4G' }
const browsers = { chromium: 'Chrome', firefox: 'Firefox', webkit: 'Safari' }
const names: Record<string, string> = { font: 'Geist Markdown', pierre: 'marked + Pierre', highlightjs: 'marked + highlight.js', shiki: 'marked + Shiki' }

type Row = { id: string, ms: number, note?: string }

const time = (ms: number) => ms < 10 ? `${ms.toFixed(1)} ms` : `${Math.round(ms).toLocaleString('en')} ms`
const kilobytes = (bytes: number) => `${Math.round(bytes / 1000).toLocaleString('en')} KB`

function Tabs<T extends string>({ name, label, options, value, onChange }: { name: string, label: string, options: Record<T, string>, value: T, onChange: (value: T) => void }) {
  return (
    <fieldset className="tabs">
      <legend className="hidden">{label}</legend>
      {Object.entries<string>(options).map(([id, text]) => (
        <label key={id}><input type="radio" name={name} checked={value === id} onChange={() => onChange(id as T)} />{text}</label>
      ))}
    </fieldset>
  )
}

function Select<T extends string>({ label, options, value, onChange }: { label: string, options: Record<T, string>, value: T, onChange: (value: T) => void }) {
  return (
    <select aria-label={label} value={value} onChange={e => onChange(e.target.value as T)}>
      {Object.entries<string>(options).map(([id, text]) => <option key={id} value={id}>{text}</option>)}
    </select>
  )
}

// Shorter is faster. Every bar of a figure has the same scale, which starts at zero.
function Bars({ rows, caption, controls, children }: { rows: Row[], caption: string, controls: ReactNode, children: ReactNode }) {
  const most = Math.max(...rows.map(row => row.ms))
  return (
    <figure>
      <div className="bar">{controls}</div>
      <figcaption>{caption}</figcaption>
      <dl>
        {[...rows].sort((a, b) => a.ms - b.ms).map(({ id, ms, note }) => (
          <div key={id} className={id === 'font' ? 'font' : ''}>
            <dt>{names[id]}{note && <small>{note}</small>}</dt>
            <dd><i style={{ width: `${ms / most * 100}%` }} /><span>{time(ms)}</span></dd>
          </div>
        ))}
      </dl>
      {children}
    </figure>
  )
}

export function Benchmark({ recorded }: { recorded: Recorded }) {
  const [size, setSize] = useState<keyof typeof sizes>(5000)
  const [layout, setLayout] = useState<keyof typeof layouts>('lazy')
  const [framework, setFramework] = useState<keyof typeof frameworks>('html')
  const [device, setDevice] = useState<keyof typeof devices>('fast')
  const [kind, setKind] = useState<keyof typeof kinds>('stream')
  const [browser, setBrowser] = useState<keyof typeof browsers | 'live'>('chromium')
  const [live, setLive] = useState<Recorded['work']>({})
  const [state, setState] = useState<'idle' | 'running' | 'failed'>('idle')
  useEffect(() => { if (browser === 'live' && !live[key('live')]) setBrowser('chromium') })

  function key(browser: string) { return [browser, size, layout, kind].join() }
  const load = recorded.load[[framework, size, layout, device].join()]
  const work = (browser === 'live' ? live : recorded.work)[key(browser)]
  const run = async () => {
    setState('running')
    try {
      const { live } = await import('./bench/live.js')
      await live({ size: +size, lazy: layout === 'lazy' }, (kind: string, times: Record<string, number>) => {
        setLive(all => ({ ...all, [['live', size, layout, kind].join()]: times }))
        if (kind === 'stream') setBrowser('live')
      })
      setState('idle')
    } catch (error) {
      console.error(error)
      setState('failed')
    }
  }

  return (
    <div className="benchmark">
      <div className="controls">
        <Select label="Length of the document" options={sizes} value={`${size}` as never} onChange={value => setSize(+value as never)} />
        <Tabs name="layout" label="What is laid out" options={layouts} value={layout} onChange={setLayout} />
      </div>
      <div className="figures">
        <Bars
          caption="Opening a page, until the document is painted"
          controls={<><Tabs name="framework" label="Framework" options={frameworks} value={framework} onChange={setFramework} /><Select label="Device" options={devices} value={device} onChange={setDevice} /></>}
          rows={Object.entries(load).map(([id, { ms, js, total }]) => ({ id, ms, note: `${kilobytes(total)}, ${js ? `${kilobytes(js)} of it JavaScript` : 'no JavaScript'}` }))}
        >
          <p>{framework === 'html' ? 'Highlighted ahead of time, so the page has no script.' : framework === 'next' ? 'A server component in a static export.' : 'Rendered in the browser.'}</p>
        </Bars>
        <Bars
          caption="Changing the text, until layout is finished"
          controls={<><Tabs name="kind" label="Change" options={kinds} value={kind} onChange={setKind} /><Select label="Browser" options={{ ...browsers, ...live[key('live')] && { live: 'This browser' } }} value={browser} onChange={setBrowser} /></>}
          rows={Object.entries(work).map(([id, ms]) => ({ id, ms }))}
        >
          <p role="status">{state === 'failed' ? 'The benchmark stopped. Reload the page and run it again.' : state === 'running' ? 'Measuring. Keep this tab in front.' : browser === 'live' ? 'Measured just now, on your device.' : 'Recorded. Run it here to see your own numbers.'}</p>
          <button onClick={run} disabled={state === 'running'}>Run in this browser</button>
        </Bars>
      </div>
    </div>
  )
}
