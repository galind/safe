import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'
import sharp from 'sharp'
import { createApp } from '../server/app.ts'
import { blankWatch, type Watch } from '../shared/model.ts'

const sample = { brand: 'Demo', model: 'Example' }
const watches = '/watches'

function json(method: string, value: unknown, headers: Record<string, string> = {}) {
  return {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(value),
  }
}

function match(method: string, watch: Watch) {
  return { method, headers: { 'If-Match': String(watch.revision) } }
}

function upload(watch: Watch, bytes: Buffer, type = 'image/png'): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': type, 'If-Match': String(watch.revision) },
    body: new Uint8Array(bytes),
  }
}

function picture(width = 16, height = 8) {
  return sharp({ create: { width, height, channels: 3, background: '#357a80' } })
}

async function success<T = Watch>(response: Promise<Response>, status = 200): Promise<T> {
  const result = await response
  assert.equal(result.status, status)
  assert.match(result.headers.get('content-type') ?? '', /^application\/json/)
  return result.json()
}

async function failure(response: Promise<Response>, status: number) {
  const body = await success<{ error: string }>(response, status)
  assert.deepEqual(Object.keys(body), ['error'])
  assert.equal(typeof body.error, 'string')
  assert.ok(body.error.length)
  assert.doesNotMatch(body.error, /secret|sqlite|stack/i)
}

async function listen(dir: string, appOrigin: string) {
  const { app, close } = createApp(dir, appOrigin)
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  return {
    origin: 'http://127.0.0.1:' + address.port,
    async stop() {
      server.close()
      await once(server, 'close')
      close()
    },
  }
}

async function fixture(t: TestContext, appOrigin = '') {
  const dir = mkdtempSync(join(tmpdir(), 'safe-test-'))
  let service = await listen(dir, appOrigin)
  t.after(async () => {
    await service.stop()
    rmSync(dir, { recursive: true, force: true })
  })
  function request(path: string, init?: RequestInit) {
    return fetch(service.origin + '/api' + path, init)
  }
  return {
    dir,
    get origin() {
      return service.origin
    },
    request,
    create: (extra: object = {}) =>
      success(request(watches, json('POST', { ...sample, ...extra })), 201),
    list: () => success<Watch[]>(request(watches)),
    async reopen() {
      await service.stop()
      assert.deepEqual(readdirSync(dir), ['safe.sqlite'])
      service = await listen(dir, appOrigin)
    },
  }
}

test('creates complete records, edits sections, lists newest first and deletes', async (t) => {
  const { request, create, list } = await fixture(t)
  const health = await request('/health')
  assert.equal(health.status, 200)
  assert.equal(health.headers.get('cache-control'), 'no-store')
  assert.equal(health.headers.has('access-control-allow-origin'), false)
  assert.deepEqual(await list(), [])
  const first = await create({ brand: '  Demo  ', id: 'ignored', photos: ['ignored'], revision: 99 })
  assert.notEqual(first.id, 'ignored')
  assert.equal(new Date(first.createdAt).toISOString(), first.createdAt)
  assert.deepEqual(first, {
    ...blankWatch(),
    ...sample,
    id: first.id,
    createdAt: first.createdAt,
    updatedAt: first.createdAt,
    photos: [],
    revision: 1,
  })

  const second = await create({ model: 'Second', status: 'wishlist' })
  const values = {
    ...blankWatch('archive'),
    ...sample,
    box: 'Aftermarket',
    papers: 'Receipt',
    notes: "Strap 1'); DROP TABLE watches; --\nDial ☽",
    acquired: '2024-02-29',
    reference: 'R'.repeat(200),
    provenance: 'P'.repeat(10_000),
  }
  const path = watches + '/' + first.id
  const edited = await success(request(path, json('PUT', { ...values, revision: first.revision })))
  assert.deepEqual(edited, { ...first, ...values, updatedAt: edited.updatedAt, revision: 2 })
  assert.deepEqual(await list(), [second, edited])
  const removed = await request(path, match('DELETE', edited))
  assert.equal(removed.status, 204)
  assert.equal(await removed.text(), '')
  assert.deepEqual(await list(), [second])
  await failure(request(path, match('DELETE', edited)), 404)
  await failure(request(path, json('PUT', { ...sample, revision: 2 })), 404)
})

test('rejects invalid watch data, malformed bodies, identifiers and revisions with JSON errors', async (t) => {
  const { request, list, create } = await fixture(t)
  for (const invalid of [
    { brand: undefined },
    { brand: ' \t' },
    { model: '' },
    { model: 'X'.repeat(201) },
    { price: 42 },
    { box: true },
    { status: 'invalid' },
    { seller: 's'.repeat(201) },
    { provenance: 'p'.repeat(10_001) },
    { notes: 'n'.repeat(10_001) },
    { acquired: '2023-02-29' },
    { acquired: '2024-04-31' },
    { acquired: '2025-1-01' },
    { acquired: '2026-01-01T00:00:00Z' },
  ]) {
    await failure(request(watches, json('POST', { ...sample, ...invalid })), 400)
  }
  await failure(request(watches, { ...json('POST', {}), body: '{"secret":' }), 400)
  await failure(request(watches, { method: 'POST', body: JSON.stringify(sample) }), 415)
  await failure(request(watches, json('POST', { ...sample, notes: 'n'.repeat(170_000) })), 413)
  assert.deepEqual(await list(), [])

  const watch = await create({ notes: 'x'.repeat(10_000) })
  const path = watches + '/' + watch.id
  await failure(request(path, json('PUT', sample)), 400)
  await failure(request(path, json('PUT', { ...sample, revision: '1' })), 400)
  await failure(request(path, { method: 'DELETE' }), 400)
  for (const value of ['0', '1.0', '1e0', '*', '1,2', '9999999999999999999999']) {
    await failure(request(path, { method: 'DELETE', headers: { 'If-Match': value } }), 400)
  }
  await failure(request('/watches/not-an-id', match('DELETE', watch)), 400)
  await failure(request('/photos/%zz'), 400)
  await failure(request('/photos/' + randomUUID()), 404)
  await failure(request('/missing'), 404)
  assert.deepEqual(await list(), [watch])
})

test('checks browser origins on writes, ignores forwarded headers and never enables CORS', async (t) => {
  const { origin, request, list } = await fixture(t, '')
  const outside = 'https://other.invalid'
  await failure(
    request(
      watches,
      json('POST', sample, {
        Origin: outside,
        'X-Forwarded-Proto': 'https',
        'X-Forwarded-Host': 'other.invalid',
      }),
    ),
    403,
  )
  await failure(request(watches, json('POST', sample, { Origin: 'null' })), 403)
  await failure(request(watches, json('POST', sample, { 'Sec-Fetch-Site': 'cross-site' })), 403)
  await failure(
    request(watches, json('POST', sample, { Origin: origin.replace('http:', 'https:') })),
    403,
  )
  const preflight = await request(watches, {
    method: 'OPTIONS',
    headers: {
      Origin: outside,
      'Access-Control-Request-Method': 'POST',
    },
  })
  assert.equal(preflight.headers.has('access-control-allow-origin'), false)
  const watch = await success(
    request(watches, json('POST', sample, { Origin: origin, 'Sec-Fetch-Site': 'same-origin' })),
    201,
  )
  const path = watches + '/' + watch.id
  await failure(request(path, { method: 'DELETE', headers: { Origin: outside, 'If-Match': '1' } }), 403)
  assert.deepEqual(await list(), [watch])
})

test('APP_ORIGIN allows the configured proxy origin and rejects a different browser origin', async (t) => {
  const proxy = 'https://safe.invalid:8443'
  const { request, origin, list } = await fixture(t, proxy + '/')
  await failure(request(watches, json('POST', sample, { Origin: origin })), 403)
  await failure(request(watches, json('POST', sample, { Origin: 'https://safe.invalid' })), 403)
  const watch = await success(request(watches, json('POST', sample, { Origin: proxy })), 201)
  assert.deepEqual(await list(), [watch])
})

test('auto-orients images, strips EXIF and serves separate WebPs after the database reopens', async (t) => {
  const { request, create, reopen, list } = await fixture(t)
  const watch = await create({ serial: 'Test serial' })
  const jpeg = await picture(3200, 1600).jpeg().withMetadata({ orientation: 6 }).toBuffer()
  assert.ok((await sharp(jpeg).metadata()).exif)
  const path = watches + '/' + watch.id
  const saved = await success(request(path + '/photos', upload(watch, jpeg, 'image/jpeg')))
  assert.equal(saved.photos.length, 1)
  assert.equal(saved.revision, 2)
  const edited = await success(request(path, json('PUT', { ...sample, notes: 'Saved', revision: 2 })))
  assert.deepEqual(edited.photos, saved.photos)
  assert.equal(edited.revision, 3)

  await reopen()
  assert.deepEqual(await list(), [edited])
  const url = '/photos/' + saved.photos[0]
  for (const [suffix, width, height] of [
    ['', 1280, 2560],
    ['?size=thumb', 320, 640],
  ] as const) {
    const response = await request(url + suffix)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type'), 'image/webp')
    assert.equal(response.headers.get('cache-control'), 'no-store')
    const info = await sharp(Buffer.from(await response.arrayBuffer())).metadata()
    assert.equal(info.format, 'webp')
    assert.equal(info.width, width)
    assert.equal(info.height, height)
    assert.equal(info.exif, undefined)
    assert.equal(info.orientation, undefined)
  }
  assert.equal((await request(path, match('DELETE', edited))).status, 204)
  await failure(request(url), 404)
  await failure(request(url + '?size=thumb'), 404)
  await reopen()
  assert.deepEqual(await list(), [])
})

test('cover moves first, retains remaining order and belongs only to its own watch', async (t) => {
  const { origin, request, create, list, reopen } = await fixture(t)
  const watch = await create()
  const path = watches + '/' + watch.id + '/photos'
  const first = await success(request(path, upload(watch, await picture().png().toBuffer())))
  const second = await success(
    request(path, upload(first, await picture().webp().toBuffer(), 'image/webp')),
  )
  const third = await success(
    request(path, upload(second, await picture().jpeg().toBuffer(), 'image/jpeg')),
  )
  const [a, b, c] = third.photos
  assert.equal(new Set(third.photos).size, 3)
  assert.deepEqual(first.photos, [a])
  assert.deepEqual(second.photos, [a, b])
  assert.equal(third.revision, 4)

  // Same request shape as browser fetch, including the empty PUT body.
  const cover = await success(
    request(path + '/' + c + '/cover', {
      method: 'PUT',
      headers: { Origin: origin, 'If-Match': String(third.revision) },
    }),
  )
  assert.deepEqual(cover.photos, [c, a, b])
  assert.equal(cover.revision, 5)
  await reopen()
  assert.deepEqual(await list(), [cover])

  const other = await create({ model: 'Other' })
  const wrongPath = watches + '/' + other.id + '/photos/' + c
  await failure(request(wrongPath + '/cover', match('PUT', other)), 404)
  await failure(request(wrongPath, match('DELETE', other)), 404)
  assert.deepEqual(await list(), [other, cover])

  const removed = await success(request(path + '/' + c, match('DELETE', cover)))
  assert.deepEqual(removed.photos, [a, b])
  assert.equal(removed.revision, 6)
  await failure(request('/photos/' + c), 404)
  await failure(request(path + '/' + c + '/cover', match('PUT', removed)), 404)
  assert.deepEqual(await list(), [other, removed])
})

test('only one concurrent upload commits and every stale write is rejected', async (t) => {
  const { request, create, list } = await fixture(t)
  const watch = await create()
  const path = watches + '/' + watch.id
  const png = await picture(800, 600).png().toBuffer()
  const responses = await Promise.all([
    request(path + '/photos', upload(watch, png)),
    request(path + '/photos', upload(watch, png)),
  ])
  responses.sort((a, b) => a.status - b.status)
  const winner = await success(Promise.resolve(responses[0]))
  await failure(Promise.resolve(responses[1]), 409)
  assert.equal(winner.revision, 2)
  assert.equal(winner.photos.length, 1)
  const photo = path + '/photos/' + winner.photos[0]
  await failure(request(path, json('PUT', { ...sample, notes: 'Lost edit', revision: 1 })), 409)
  await failure(request(path, match('DELETE', watch)), 409)
  await failure(request(path + '/photos', upload(watch, png)), 409)
  await failure(request(photo + '/cover', match('PUT', watch)), 409)
  await failure(request(photo, match('DELETE', watch)), 409)
  assert.deepEqual(await list(), [winner])
})

test('invalid, mismatched and oversized uploads leave no gallery or revision changes', async (t) => {
  const { request, create, list } = await fixture(t)
  const watch = await create()
  const path = watches + '/' + watch.id + '/photos'
  const png = await picture().png().toBuffer()
  await failure(request(path, upload(watch, Buffer.alloc(0))), 400)
  await failure(request(path, upload(watch, Buffer.from('<svg>secret</svg>'))), 400)
  await failure(request(path, upload(watch, png.subarray(0, 20))), 400)
  await failure(request(path, upload(watch, png, 'image/jpeg')), 400)
  await failure(request(path, upload(watch, png, 'image/gif')), 415)
  await failure(request(path, upload(watch, Buffer.alloc(20 * 1024 * 1024 + 1))), 413)
  await failure(
    request(path, {
      method: 'POST',
      headers: { 'Content-Type': 'image/png' },
      body: new Uint8Array(png),
    }),
    400,
  )
  assert.deepEqual(await list(), [watch])
})

test('animated PNG and WebP uploads cannot silently become single-frame photos', async (t) => {
  const { request, create, list } = await fixture(t)
  const watch = await create()
  const path = watches + '/' + watch.id + '/photos'
  // Two 8x8 frames, red then blue. Sharp reports no page count for APNG.
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAACGFjVEwAAAACAAAAAPONk3AAAAAaZmNUTAAAAAAAAAAIAAAACAAAAAAAAAAAAAEAAgAA/F3r2gAAABJJREFUCJlj+M/AgBVhFx20EgAo/z/BUyqnpQAAABpmY1RMAAAAAQAAAAgAAAAIAAAAAAAAAAAAAQACAABnLgEOAAAAFGZkQVQAAAACCJljYGD4jwMNKQkAqXA/wZo5aWEAAAAASUVORK5CYII=',
    'base64',
  )
  const frames = Buffer.concat([Buffer.alloc(8 * 8 * 3, 50), Buffer.alloc(8 * 8 * 3, 180)])
  const webp = await sharp(frames, { raw: { width: 8, height: 16, channels: 3, pageHeight: 8 } })
    .webp({ delay: [100, 100] })
    .toBuffer()
  await failure(request(path, upload(watch, png)), 400)
  await failure(request(path, upload(watch, webp, 'image/webp')), 400)
  assert.deepEqual(await list(), [watch])
})

test('caps the gallery at twelve photos and frees capacity on deletion', async (t) => {
  const { request, create, list } = await fixture(t)
  let watch = await create()
  const path = watches + '/' + watch.id + '/photos'
  const png = await picture().png().toBuffer()
  for (let i = 0; i < 12; i++) {
    watch = await success(request(path, upload(watch, png)))
  }
  assert.equal(watch.photos.length, 12)
  await failure(request(path, upload(watch, png)), 400)
  assert.deepEqual(await list(), [watch])
  const fewer = await success(request(path + '/' + watch.photos[1], match('DELETE', watch)))
  const full = await success(request(path, upload(fewer, png, 'application/octet-stream')))
  assert.equal(full.photos.length, 12)
  assert.deepEqual(full.photos.slice(0, -1), fewer.photos)
})

test('a failed revision update rolls back the photo insert without exposing database errors', async (t) => {
  const { dir, request, create, list } = await fixture(t)
  const watch = await create()
  const db = new DatabaseSync(join(dir, 'safe.sqlite'))
  try {
    db.exec(`CREATE TRIGGER fail_update BEFORE UPDATE OF revision ON watches
      BEGIN SELECT RAISE(ABORT, 'secret database failure'); END`)
  } finally {
    db.close()
  }
  const bytes = await picture().png().toBuffer()
  await failure(request(watches + '/' + watch.id + '/photos', upload(watch, bytes)), 500)
  assert.deepEqual(await list(), [watch])
})

test('retries are scoped to one new-watch form, including across restart or removal', async (t) => {
  const { request, list, reopen } = await fixture(t)
  const key = randomUUID().replaceAll('-', '')
  const submit = () => request(watches, json('POST', sample, { 'Idempotency-Key': key }))
  const w = await success(submit(), 201)
  await reopen()
  assert.deepEqual(await success(submit(), 201), w)
  await failure(
    request(watches, json('POST', { ...sample, brand: 'Other' }, { 'Idempotency-Key': key })),
    409,
  )
  assert.deepEqual(await list(), [w])
  assert.equal((await request(watches + '/' + w.id, match('DELETE', w))).status, 204)
  await failure(submit(), 409)
  assert.deepEqual(await list(), [])
})
