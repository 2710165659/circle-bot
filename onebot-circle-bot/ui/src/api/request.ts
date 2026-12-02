export async function request<T>(path: string, body?: object): Promise<T> {
  const response = await fetch(path, body === undefined ? { cache: 'no-store' } : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error || '操作失败。')
  return result
}

export function errorText(error: unknown) {
  return error instanceof Error ? error.message : '操作失败。'
}
