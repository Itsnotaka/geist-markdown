import { title, type TitleScene } from './title'
import { transform, type TransformScene } from './transform'

interface SceneBase {
  id?: string
  duration?: number
  overlap?: number
  under?: boolean
}

export type Scene = SceneBase & (TransformScene | TitleScene)
export type SceneType = Scene['type']
export const builders = { title, transform }
