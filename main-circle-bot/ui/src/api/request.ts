export async function fetchManagement(path: string, body?: object, signal?: AbortSignal) {
  const token = localStorage.getItem('management-token')
  const headers = new Headers(body === undefined ? undefined : { 'Content-Type': 'application/json' })
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const response = await fetch(path, {
    cache: 'no-store',
    headers, signal,
    ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
  })
  if (!response.ok) {
    const result = await response.json()
    throw new Error(result.error || '操作失败。')
  }
  return response
}

export async function request<T>(path: string, body?: object): Promise<T> {
  return (await fetchManagement(path, body)).json()
}

export function errorText(error: unknown) {
  return error instanceof Error ? error.message : '操作失败。'
}
