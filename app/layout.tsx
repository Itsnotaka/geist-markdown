import { Geist, Geist_Mono } from 'next/font/google'
import localFont from 'next/font/local'
import type { ReactNode } from 'react'
import './globals.css'

const sans = Geist({ subsets: ['latin'], variable: '--font-sans' })
const mono = Geist_Mono({ subsets: ['latin'], variable: '--font-mono', preload: false })
// document mode only, see font/build.py. block: the fallback would draw the raw markdown sideways
const markdown = localFont({ src: '../package/geist-markdown.woff2', variable: '--font-markdown', display: 'block', adjustFontFallback: false })

export const metadata = { title: 'Geist Markdown', description: 'A font that renders markdown. Parsing, line breaks and layout are OpenType rules.' }

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en" className={`${sans.variable} ${mono.variable} ${markdown.variable}`}><body>{children}</body></html>
}
