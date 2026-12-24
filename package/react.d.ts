import type { HTMLAttributes, ReactElement, ReactNode, Ref } from 'react'

export interface MarkdownProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  /** The markdown. Or pass it as children, as a string: `<Markdown>{md}</Markdown>`. */
  text?: string
  children?: ReactNode
  /** The text is still arriving: draws a caret, and closes bold, code or links that are still open. */
  streaming?: boolean
  /** Shape only what is near the screen. Default: true. */
  lazy?: boolean
  /** Font size: a number of pixels, or any CSS length. Default: 16. */
  size?: number | string
  /** A CSS font-palette, as "light", "dark" or "--my-palette". Default: "light". */
  palette?: string
  /** Not in a server component. */
  ref?: Ref<HTMLDivElement>
}

export function Markdown(props: MarkdownProps): ReactElement
