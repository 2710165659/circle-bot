import type { QQApi } from './QQApi.js'
import type { CurrentUser } from './model/CurrentUser.js'
import type { ImageUploadRequest } from './model/ImageUploadRequest.js'
import type { MediaUploadResponse } from './model/MediaUploadResponse.js'
import type { ReceivedMessage } from './model/ReceivedMessage.js'
import type { ReplyOptions } from './model/ReplyOptions.js'
import type { SendMessageRequest } from './model/SendMessageRequest.js'
import type { SendMessageResponse } from './model/SendMessageResponse.js'
import type { SendPrivateMessageRequest } from './model/SendPrivateMessageRequest.js'

export class QQMessages {
  static sendGroup(api: QQApi, groupOpenId: string, message: SendMessageRequest): Promise<SendMessageResponse> {
    return api.request(`${this.targetPath('group', groupOpenId)}/messages`, message)
  }

  static sendPrivate(api: QQApi, userOpenId: string, message: SendPrivateMessageRequest): Promise<SendMessageResponse> {
    return api.request(`${this.targetPath('private', userOpenId)}/messages`, message)
  }

  static async sendImage(
    api: QQApi,
    kind: ReceivedMessage['kind'],
    targetOpenId: string,
    imageUrl: string,
    reply?: ReplyOptions,
  ): Promise<SendMessageResponse> {
    const url = new URL(imageUrl)
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
      throw new Error('Expected a public HTTP(S) image URL')
    }
    const path = this.targetPath(kind, targetOpenId)
    const upload: ImageUploadRequest = { file_type: 1, url: url.href, srv_send_msg: false }
    const media = await api.request<MediaUploadResponse>(`${path}/files`, upload)
    if (!media.file_info) throw new Error('QQ API did not return file_info')
    const message: SendMessageRequest = { msg_type: 7, media: { file_info: media.file_info }, ...reply }
    return api.request(`${path}/messages`, message)
  }

  static getCurrentUser(api: QQApi): Promise<CurrentUser> {
    return api.request('/users/@me')
  }

  private static targetPath(kind: ReceivedMessage['kind'], openId: string): `/v2/${string}` {
    if (!/^[a-z0-9_-]+$/i.test(openId)) throw new Error('Expected a QQ OpenID')
    return `/v2/${kind === 'group' ? 'groups' : 'users'}/${encodeURIComponent(openId)}`
  }
}
