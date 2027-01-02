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
import { blankWatch, limits, type Watch } from '../shared/model.ts'
import { euroAmount, euroCents } from '../shared/price.ts'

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

test('catalogue routes leave missing assets, unknown paths and API errors alone', async (t) => {
  const { origin, request } = await fixture(t)
  for (const path of [
    '/unknown',
    '/assets/missing.js',
    '/watches/unknown/missing.css',
    '/archive/other',
  ]) {
    const response = await fetch(origin + path)
    assert.equal(response.status, 404)
    assert.equal(await response.text(), '')
  }
  assert.equal((await fetch(origin + '/collection', { method: 'POST' })).status, 404)
  await failure(request('/collection'), 404)
})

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
    box: 'Replacement',
    papers: 'Original',
    condition: 'Excellent',
    diameter: 30.5,
    lugWidth: 16,
    priceCents: 0,
    notes: "Strap 1'); DROP TABLE watches; --\nDial ☽",
    acquired: '2024-02-29',
    reference: 'R'.repeat(200),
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
    { price: '9.500 EUR' },
    { priceCents: -1 },
    { priceCents: 123.45 },
    { priceCents: '1200' },
    { priceCents: Number.MAX_SAFE_INTEGER + 1 },
    { diameter: -7 },
    { lugWidth: 0 },
    { diameter: '30 mm' },
    { condition: 'Custom' },
    { papers: 'Receipt' },
    { box: true },
    { status: 'invalid' },
    { seller: 's'.repeat(201) },
    { notes: 'n'.repeat(limits.longText + 1) },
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

test('euro prices round-trip exactly and reject invalid or unsafe amounts', () => {
  assert.equal(euroCents('9.500'), 950000)
  assert.equal(euroCents('9500,5'), 950050)
  assert.equal(euroCents('0.29'), 29)
  assert.equal(euroAmount(950001), '9.500,01')
  for (const cents of [0, 1, 29, 100000, 1999999, Number.MAX_SAFE_INTEGER]) {
    assert.equal(euroCents(euroAmount(cents)), cents)
  }
  for (const value of ['', 'EUR 10', '1,234', '0.123', '1e3', '2..000', '-1', '90071992547409,92']) {
    assert.equal(euroCents(value), null)
  }
})

test('custom names are reused across sections and normalized for direct saves and edits', async (t) => {
  const { create, request, reopen } = await fixture(t)
  const watch = await create({ brand: '  Demo   Co ', material: 'Tantalum', seller: 'House   One' })
  assert.equal(watch.brand, 'Demo Co')
  assert.equal(watch.seller, 'House One')
  await reopen()
  const second = await create({
    status: 'wishlist',
    brand: 'DEMO CO',
    material: 'TANTALUM',
    seller: ' house one ',
  })
  assert.equal(second.brand, watch.brand)
  assert.equal(second.material, watch.material)
  assert.equal(second.seller, watch.seller)
  const edited = await success(
    request(watches + '/' + second.id, json('PUT', { ...second, material: 'rose   GOLD' })),
  )
  assert.equal(edited.material, 'Rose gold')
})

test('upgrading a saved watch preserves its photos and old fields through edits and restarts', async (t) => {
  const { create, request, dir, reopen, list } = await fixture(t)
  const original = await create({ status: 'archive' })
  const path = watches + '/' + original.id
  const saved = await success(
    request(path + '/photos', upload(original, await picture().png().toBuffer())),
  )
  const old = {
    ...sample,
    status: 'archive',
    material: 'Rose Gold',
    diameter: '30.5',
    lugWidth: '16',
    price: '9.500 EUR',
    condition: 'Almost new',
    box: 'Aftermarket',
    papers: 'Receipt',
    notes: 'N'.repeat(10_000),
    provenance: 'P'.repeat(10_000),
    calibre: 'C1',
    dial: 'Blue',
  }
  const db = new DatabaseSync(join(dir, 'safe.sqlite'))
  try {
    db.prepare('UPDATE watches SET details = ? WHERE id = ?').run(JSON.stringify(old), saved.id)
  } finally {
    db.close()
  }
  await reopen()
  const [converted] = await list()
  assert.deepEqual(converted, {
    ...saved,
    priceCents: 950000,
    diameter: 30.5,
    lugWidth: 16,
    material: 'Rose Gold',
    condition: 'Almost new',
    box: 'Aftermarket',
    papers: 'Receipt',
    notes: old.notes + '\n\nProvenance: ' + old.provenance + '\n\nCalibre: C1\n\nDial: Blue',
  })
  const updated = await success(request(path, json('PUT', { ...converted, status: 'collection' })))
  await reopen()
  assert.deepEqual(await list(), [updated])
  assert.equal(updated.notes, converted.notes)
  assert.equal(updated.condition, 'Almost new')
  assert.equal(updated.priceCents, 950000)
  assert.equal((await request('/photos/' + updated.photos[0])).status, 200)
})

test('legacy prices need explicit EUR and unclear amounts remain readable in notes', async (t) => {
  const { create, dir, reopen, list } = await fixture(t)
  const cases: [string, number | null][] = [
    ['', null],
    ['€ 0', 0],
    ['EUR 1,234.50', 123450],
    ['1.234,56 €', 123456],
    ['123.45 EUR', 12345],
    ['1,500 USD', null],
    ['900', null],
    ['about 2k EUR', null],
  ]
  const rows: Watch[] = []
  for (const _ of cases) rows.push(await create())
  const db = new DatabaseSync(join(dir, 'safe.sqlite'))
  try {
    for (const [index, [price]] of cases.entries()) {
      const row = rows[index]
      const old = { ...sample, price, diameter: '30,5 mm', lugWidth: 'unknown', status: 'collection' }
      db.prepare('UPDATE watches SET details = ? WHERE id = ?').run(JSON.stringify(old), row.id)
    }
  } finally {
    db.close()
  }
  await reopen()
  const watches = (await list()).reverse()
  for (const [index, [price, cents]] of cases.entries()) {
    const watch = watches[index]
    assert.equal(watch.priceCents, cents)
    assert.equal(watch.diameter, 30.5)
    assert.equal(watch.lugWidth, null)
    assert.equal(
      watch.notes,
      'Lug width: unknown' + (price && cents === null ? '\n\nOriginal purchase price: ' + price : ''),
    )
  }
  await reopen()
  assert.deepEqual((await list()).reverse(), watches)
})

test('sales are optional, validated with the purchase, and survive edits and restarts', async (t) => {
  const { request, list, reopen } = await fixture(t)
  const sale = {
    ...sample,
    status: 'archive',
    seller: 'Dealer',
    acquired: '2021-01-10',
    priceCents: 520029,
    sold: '2021-01-10',
    salePriceCents: 0,
    soldVia: 'Shop',
  }
  for (const invalid of [
    { status: 'collection' },
    { status: 'wishlist' },
    { sold: '2021-01-09' },
    { sold: '2021-02-29' },
    { sold: '9999-12-31' },
    { sold: '2021-01-10T00:00:00Z' },
    { salePriceCents: -1 },
    { salePriceCents: 0.1 },
    { salePriceCents: '0' },
    { salePriceCents: Number.MAX_SAFE_INTEGER + 1 },
    { soldVia: 'x'.repeat(201) },
  ])
    await failure(request(watches, json('POST', { ...sale, ...invalid })), 400)
  assert.deepEqual(await list(), [])
  const headers = { 'Idempotency-Key': randomUUID().replaceAll('-', '') }
  const submit = () => request(watches, json('POST', sale, headers))
  const first = await success(submit(), 201)
  await reopen()
  assert.deepEqual(await success(submit(), 201), first)
  assert.equal(first.seller, 'Dealer')
  assert.equal(first.soldVia, 'Shop')
  assert.equal(first.salePriceCents, 0)
  const path = watches + '/' + first.id
  await failure(request(path, json('PUT', { ...first, acquired: '2021-01-11' })), 400)
  const edited = await success(request(path, json('PUT', { ...first, salePriceCents: 490029 })))
  assert.equal(edited.revision, 2)
  await failure(request(path, json('PUT', first)), 409)
  await failure(submit(), 409)
  // Older tabs cannot silently discard the sale on edit or move.
  const legacy = { ...sample, revision: 2, status: 'archive', notes: 'Updated' }
  await failure(request(path, json('PUT', { ...legacy, status: 'collection' })), 400)
  const saved = await success(request(path, json('PUT', legacy)))
  assert.equal(saved.salePriceCents, 490029)
  assert.equal(saved.sold, first.sold)
  assert.equal(saved.soldVia, first.soldVia)
  await reopen()
  assert.deepEqual(await list(), [saved])
  const restored = await success(
    request(
      path,
      json('PUT', {
        ...saved,
        status: 'collection',
        sold: '',
        salePriceCents: null,
        soldVia: '',
      }),
    ),
  )
  assert.equal(restored.salePriceCents, null)
  assert.equal(restored.status, 'collection')
})

test('pre-sale EUR archives get empty sale fields without breaking save retries', async (t) => {
  const { request, dir, reopen, list } = await fixture(t)
  const headers = { 'Idempotency-Key': randomUUID().replaceAll('-', '') }
  const submit = () =>
    request(watches, json('POST', { ...sample, status: 'archive', priceCents: 29 }, headers))
  const first = await success(submit(), 201)
  const db = new DatabaseSync(join(dir, 'safe.sqlite'))
  try {
    db.exec(
      "UPDATE watches SET details = json_remove(details, '$.sold', '$.salePriceCents', '$.soldVia')",
    )
  } finally {
    db.close()
  }
  await reopen()
  assert.deepEqual(await list(), [first])
  assert.deepEqual(await success(submit(), 201), first)
  const edited = await success(
    request(watches + '/' + first.id, json('PUT', { ...first, soldVia: 'Local' })),
  )
  assert.equal(edited.soldVia, 'Local')
  assert.equal(edited.priceCents, 29)
})
