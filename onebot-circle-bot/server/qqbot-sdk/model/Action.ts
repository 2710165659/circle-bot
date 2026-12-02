import type { Permission } from './Permission.js'
import type { Modal } from './Modal.js'

export interface Action {
  type?: 0 | 1 | 2
  permission?: Permission
  data?: string
  click_limit?: number
  unsupport_tips?: string
  enter?: boolean
  reply?: boolean
  anchor?: number
  modal?: Modal
}
