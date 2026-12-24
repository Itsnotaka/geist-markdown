import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { create } from 'contender'
import { Document } from 'view'
import '../style.css'
import '../../app/bench/prose.css'
import 'contender.css'

function App({ text, ...rest }) {
  const [md] = useState(text)
  return <Document md={md} {...rest} />
}

const { size, layout } = document.documentElement.dataset, lazy = layout === 'lazy'
const [contender, text] = await Promise.all([create({ lazy }), fetch(`/${size}.md`).then(response => response.text())])
createRoot(document.getElementById('root')).render(<App contender={contender} text={text} lazy={lazy} />)
