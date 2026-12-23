import { climb, type ClimbScene } from './climb'

interface SceneBase {
  id?: string
  duration?: number
  overlap?: number
  under?: boolean
}

export type Scene = SceneBase & ClimbScene
export type SceneType = Scene['type']
export const builders = { climb }
