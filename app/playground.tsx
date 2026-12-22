'use client'

import { useEffect } from 'react'
import { demo } from './demo'

// playground.js, inspector.js and bench.js fill these elements directly.
export function Playground() {
  useEffect(() => void import('./playground.js'), [])
  return (
    <div>
      <div className="panes">
        <section>
          <header><span>Source</span><label><input type="checkbox" id="live" /> Use the font here too</label></header>
          <textarea id="source" spellCheck={false} aria-label="Markdown source" defaultValue={demo} />
        </section>
        <section>
          <header>
            <span id="stats" style={{ marginRight: 'auto' }} />
            <label><input type="checkbox" id="off" /> Font off</label>
            <button id="inspect">Inspect</button>
            <button id="bench">Benchmark</button>
          </header>
          <div className="markdown-box"><div className="markdown" id="out" /><svg id="overlay"><path /><path /></svg></div>
          <div id="results" />
        </section>
      </div>
      <div id="panel" />
    </div>
  )
}
