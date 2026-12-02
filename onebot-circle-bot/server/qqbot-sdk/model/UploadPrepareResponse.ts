import type { UploadPart } from './UploadPart.js'

export interface UploadPrepareResponse {
  upload_id: string
  block_size: string
  parts: UploadPart[]
  upload_config?: { concurrency?: number; retry_timeout?: number; retry_delay?: number }
}
