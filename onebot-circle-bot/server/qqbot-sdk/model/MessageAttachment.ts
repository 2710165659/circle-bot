export interface MessageAttachment {
  url: string
  filename: string
  content_type: string
  size?: number
  width?: number
  height?: number
  voice_wav_url?: string
  asr_refer_text?: string
}
