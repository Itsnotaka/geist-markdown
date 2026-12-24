import { corpus } from '../../../../app/bench/corpus.js'
import { pages } from '../../../pages.js'
import { Document } from 'view'

export const dynamicParams = false
export const generateStaticParams = () => pages.map(({ name }) => ({ page: name }))

export default async function Page({ params }) {
  const { page } = await params, { size, layout } = pages.find(({ name }) => name === page)
  return <Document md={corpus(size)} lazy={layout === 'lazy'} />
}
