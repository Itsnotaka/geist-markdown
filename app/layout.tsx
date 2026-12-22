import { GeistSans } from 'geist/font/sans'
import type { ReactNode } from 'react'
import './globals.css'

export const metadata = { title: 'Geist Markdown', description: 'An OpenType font that parses and lays out markdown.' }

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en" className={GeistSans.variable}><body>{children}</body></html>
}
