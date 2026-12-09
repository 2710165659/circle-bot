import type { Action } from './Action.js'
import type { RenderData } from './RenderData.js'

export interface Button {
  id?: string
  render_data?: RenderData
  action?: Action
  group_id?: string
}
