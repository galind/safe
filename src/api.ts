import { fieldKeys, type Watch, type WatchInput } from '../shared/model.ts'

class RequestError extends Error {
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
    throw new RequestError('Could not reach Safe. Check your connection.', 0)
  }
  if (response.status === 204 && options.method === 'DELETE') return undefined as T
  const body = await response.json().catch(() => null)
  if (!response.ok)
    throw new RequestError(body?.error || 'Safe could not complete the request.', response.status)
  if (body === null) throw new RequestError('Safe returned an incomplete response.', 0)
  return body as T
}

export function isConflict(e: unknown) {
  return e instanceof RequestError && (e.status === 409 || e.status === 404)
}

export function unconfirmed(e: unknown) {
  return e instanceof RequestError && (e.status === 0 || e.status >= 500)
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
  create: (input: WatchInput, token: string) =>
    request<Watch>('watches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': token },
      body: JSON.stringify(input),
    }),
  update: (w: Watch, input: WatchInput) =>
    request<Watch>(path(w), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      // Editing or moving a watch never sends its IDs, timestamps or photo list.
      body: JSON.stringify({ ...input, revision: w.revision }, [...fieldKeys, 'status', 'revision']),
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
