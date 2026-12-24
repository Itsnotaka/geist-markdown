import { Markdown } from 'geist-markdown/react'

export const Document = ({ md, lazy }) => <Markdown text={md} lazy={lazy} />
