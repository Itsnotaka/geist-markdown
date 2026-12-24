'use client'
import { forwardRef, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { boxed, source } from './react-server.js'
import { html, render } from './render.js'

const useDraw = typeof document === 'undefined' ? useEffect : useLayoutEffect       // React 18 warns about the latter on a server
const never = () => () => {}

export const Markdown = forwardRef(function Markdown(props, ref) {
  const md = source(props), { lazy } = props, el = useRef(null)
  // Text from the server is there already, and render() takes it over. React only sees the text of the first time,
  // the same on both sides, so it never replaces what render() has made of it since.
  const served = useSyncExternalStore(never, () => false, () => true)
  const [first] = useState(() => served ? html(md, { lazy }) : '')
  useDraw(() => render(el.current, md, { lazy }), [md, lazy])
  return boxed(props, { ref }, { ref: el, dangerouslySetInnerHTML: { __html: first }, suppressHydrationWarning: true })
})
