export interface UploadPrepareRequest {
  file_type: 1 | 2 | 3 | 4
  file_size: string
  file_name: string
  md5: string
  sha1: string
  md5_10m: string
}
