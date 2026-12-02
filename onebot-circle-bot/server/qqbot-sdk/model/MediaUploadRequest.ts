export interface MediaUploadRequest {
  file_type: 1 | 2 | 3 | 4
  url?: string
  file_name?: string
  file_data?: string
  upload_id?: string
  srv_send_msg?: boolean
}
