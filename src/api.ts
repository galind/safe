import type { Watch, WatchInput } from '../shared/model.ts'

export class RequestError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  let response: Response
  try {
    response = await fetch('/api/' + path, { signal: AbortSignal.timeout(60000), ...options })
  } catch {
    throw new RequestError('Could not reach Safe. Check your connection and refresh before retrying.', 0)
  }
  if (response.status === 204) return undefined as T
  const body = await response.json().catch(() => null)
  if (!response.ok || body === null)
    throw new RequestError(body?.error || 'Safe could not complete the request.', response.status)
  return body as T
}

export function message(e: unknown) {
  return e instanceof Error ? e.message : 'Something went wrong. Please try again.'
}

function path(w: Watch) {
  return 'watches/' + w.id
}

function revision(w: Watch) {
  return { 'If-Match': String(w.revision) }
}

export const api = {
  list: () => request<Watch[]>('watches'),
  save: (input: WatchInput, original?: Watch, token?: string) =>
    request<Watch>(original ? path(original) : 'watches', {
      method: original ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { 'Idempotency-Key': token } : {}) },
      body: JSON.stringify({ ...input, revision: original?.revision }),
    }),
  remove: (w: Watch) => request<void>(path(w), { method: 'DELETE', headers: revision(w) }),
  upload: (w: Watch, file: File) =>
    request<Watch>(path(w) + '/photos', {
      method: 'POST',
      headers: { ...revision(w), 'Content-Type': file.type || 'application/octet-stream' },
      body: file,
    }),
  cover: (w: Watch, id: string) =>
    request<Watch>(path(w) + '/photos/' + id + '/cover', { method: 'PUT', headers: revision(w) }),
  removePhoto: (w: Watch, id: string) =>
    request<Watch>(path(w) + '/photos/' + id, { method: 'DELETE', headers: revision(w) }),
}
