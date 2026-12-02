import { open } from 'node:fs/promises'
import { basename } from 'node:path'
import { createHash } from 'node:crypto'
import type { QQApi } from './QQApi.js'
import type { MediaUploadRequest } from './model/MediaUploadRequest.js'
import type { MediaUploadResponse } from './model/MediaUploadResponse.js'
import type { UploadPrepareRequest } from './model/UploadPrepareRequest.js'
import type { UploadPrepareResponse } from './model/UploadPrepareResponse.js'
import type { StreamMessageRequest } from './model/StreamMessageRequest.js'
import type { SendMessageResponse } from './model/SendMessageResponse.js'

export class QQOperations {
  static path(kind: 'group' | 'private', target: string): `/v2/${string}` {
    if (!/^[a-z0-9_-]+$/i.test(target)) throw new Error('Invalid QQ target')
    return `/v2/${kind === 'group' ? 'groups' : 'users'}/${encodeURIComponent(target)}`
  }

  static upload(api: QQApi, kind: 'group' | 'private', target: string, body: MediaUploadRequest, signal?: AbortSignal) {
    return api.request<MediaUploadResponse>(`${this.path(kind, target)}/files`, body, 'POST', signal)
  }

  static prepareUpload(api: QQApi, kind: 'group' | 'private', target: string, body: UploadPrepareRequest, signal?: AbortSignal) {
    return api.request<UploadPrepareResponse>(`${this.path(kind, target)}/upload_prepare`, body, 'POST', signal)
  }

  static finishPart(api: QQApi, kind: 'group' | 'private', target: string, body: { upload_id: string; part_index: number; block_size: string; md5: string }, signal?: AbortSignal) {
    return api.request(`${this.path(kind, target)}/upload_part_finish`, body, 'POST', signal)
  }

  static recall(api: QQApi, kind: 'group' | 'private', target: string, message: string, signal?: AbortSignal) {
    return api.request(`${this.path(kind, target)}/messages/${encodeURIComponent(message)}`, undefined, 'DELETE', signal)
  }

  static stream(api: QQApi, target: string, body: StreamMessageRequest, signal?: AbortSignal) {
    return api.request<SendMessageResponse>(`${this.path('private', target)}/stream_messages`, body, 'POST', signal)
  }

  static async uploadLocal(api: QQApi, kind: 'group' | 'private', target: string, path: string, fileType: 1 | 2 | 3 | 4, name?: string, signal?: AbortSignal) {
    const file = await open(path, 'r')
    try {
      const { size } = await file.stat()
      const fileName = name || basename(path)
      if (size <= 5 * 1024 * 1024) {
        const data = await file.readFile()
        signal?.throwIfAborted()
        return await this.upload(api, kind, target, { file_type: fileType, file_name: fileName, file_data: data.toString('base64'), srv_send_msg: false }, signal)
      }
      const md5 = createHash('md5')
      const sha1 = createHash('sha1')
      const prefix = createHash('md5')
      const buffer = Buffer.alloc(1024 * 1024)
      let position = 0
      while (position < size) {
        signal?.throwIfAborted()
        const { bytesRead } = await file.read(buffer, 0, Math.min(buffer.length, size - position), position)
        if (!bytesRead) throw new Error('File changed during upload')
        const chunk = buffer.subarray(0, bytesRead)
        md5.update(chunk)
        sha1.update(chunk)
        if (position < 10002432) prefix.update(chunk.subarray(0, Math.min(bytesRead, 10002432 - position)))
        position += bytesRead
      }
      const prepared = await this.prepareUpload(api, kind, target, {
        file_type: fileType, file_size: String(size), file_name: fileName,
        md5: md5.digest('hex'), sha1: sha1.digest('hex'), md5_10m: prefix.digest('hex'),
      }, signal)
      position = 0
      for (const part of prepared.parts) {
        signal?.throwIfAborted()
        const length = Number(part.block_size || prepared.block_size)
        if (!Number.isSafeInteger(length) || length <= 0) throw new Error('Invalid upload block size')
        const data = Buffer.alloc(Math.min(length, size - position))
        if (!data.length) throw new Error('Invalid upload parts')
        let offset = 0
        while (offset < data.length) {
          signal?.throwIfAborted()
          const { bytesRead } = await file.read(data, offset, data.length - offset, position + offset)
          if (!bytesRead) throw new Error('File changed during upload')
          offset += bytesRead
        }
        const response = await fetch(part.presigned_url, { method: 'PUT', body: data, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(60_000)]) : AbortSignal.timeout(60_000) })
        if (!response.ok) throw new Error('Part upload failed')
        await response.body?.cancel()
        await this.finishPart(api, kind, target, { upload_id: prepared.upload_id, part_index: part.index, block_size: String(data.length), md5: createHash('md5').update(data).digest('hex') }, signal)
        position += data.length
      }
      if (position !== size) throw new Error('Upload parts incomplete')
      return await this.upload(api, kind, target, { file_type: fileType, file_name: fileName, upload_id: prepared.upload_id, srv_send_msg: false }, signal)
    } finally {
      await file.close()
    }
  }
}
