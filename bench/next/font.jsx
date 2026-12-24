// In a server component this import is the version without client JavaScript. next/font preloads the font, as the other apps do.
import { Markdown } from 'geist-markdown/react'
import localFont from 'next/font/local'

const font = localFont({ src: '../../package/geist-markdown.woff2', variable: '--font-markdown', display: 'block', adjustFontFallback: false })

export const Document = ({ md, lazy }) => <Markdown text={md} lazy={lazy} className={font.variable} />
