import type { MarkdownParam } from './MarkdownParam.js'

export interface MessageMarkdown {
  template_id?: number
  custom_template_id?: string
  content?: string
  params?: MarkdownParam[]
  force_verify_image_resource?: boolean
}
