// The usual way to show a changing document in React: a memoized component for each block of markdown,
// so React and the browser leave the blocks that did not change alone.
import { memo } from 'react'
import { split } from '../../app/bench/blocks.js'

const Block = memo(({ contender, md }) => <div dangerouslySetInnerHTML={{ __html: contender.html(md) }} />)

export const Document = ({ contender, md, lazy }) => (
  <div id="document" className={`prose ${lazy ? 'lazy' : 'complete'}`}>{split(md).map((block, i) => <Block key={i} contender={contender} md={block} />)}</div>
)
