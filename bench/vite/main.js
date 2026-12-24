import { create } from 'contender'
import '../style.css'
import '../../app/bench/prose.css'
import 'contender.css'

const { size, layout } = document.documentElement.dataset
const [contender, md] = await Promise.all([create({ lazy: layout === 'lazy' }), fetch(`/${size}.md`).then(response => response.text())])
const el = document.getElementById('document')
el.classList.add(layout)
contender.mount(el, md)
