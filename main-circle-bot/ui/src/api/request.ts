export async function request<T>(path: string, body?: object): Promise<T> {
  const token = localStorage.getItem('management-token')
  const headers = new Headers(body === undefined ? undefined : { 'Content-Type': 'application/json' })
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const response = await fetch(path, {
    cache: 'no-store',
    headers,
    ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error || '操作失败。')
  return result
}

export function errorText(error: unknown) {
  return error instanceof Error ? error.message : '操作失败。'
}
