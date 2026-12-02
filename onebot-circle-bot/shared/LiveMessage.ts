export interface LiveMessage {
  id: string
  conversation: string
  sender: string
  nickname: string
  avatar?: string
  text: string
  timestamp: string
  images: { url: string; label: string }[]
}
