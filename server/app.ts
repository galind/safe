import { resolve } from 'node:path'
import express, { type ErrorRequestHandler, type Request } from 'express'
import { z } from 'zod'
import { emptySale, fields, limits, photoTypes, sectionKeys, type Field } from '../shared/model.ts'
import { routeFor } from '../shared/routes.ts'
import { openCatalogue } from './catalogue.ts'
import { RequestError } from './errors.ts'
import { normalizePhoto } from './photos.ts'

const uploadTypes = [...photoTypes, 'application/octet-stream']
const shortText = z.string().max(limits.shortText).default('')
const requiredText = z.string().max(limits.shortText).trim().min(1)
const millimetres = z.number().positive().nullable().default(null)
const date = z.union([z.literal(''), z.iso.date().refine((value) => !value.startsWith('0000'))])
const price = z.int().nonnegative().nullable()

const input = z.object({
  brand: requiredText,
  model: requiredText,
  reference: shortText,
  year: shortText,
  material: shortText,
  diameter: millimetres,
  lugWidth: millimetres,
  acquired: date.default(''),
  priceCents: price.default(null),
  seller: shortText,
  sold: date.optional(),
  salePriceCents: price.optional(),
  soldVia: z.string().max(limits.shortText).trim().optional(),
  condition: shortText,
  serial: shortText,
  box: shortText,
  papers: shortText,
  notes: z.string().max(limits.longText).default(''),
  status: z.enum(sectionKeys).default('collection'),
  // A stale editor must not overwrite migrated details with the old payload.
  price: z.never().optional(),
})
const update = input.extend({ revision: z.int().positive() })
const uuid = z.uuid()

function jsonBody<T>(req: Request, schema: z.ZodType<T>): T {
  if (!req.is('application/json')) throw new RequestError(415, 'Expected a JSON body.')
  const result = schema.safeParse(req.body)
  if (result.success) return result.data
  const field = result.error.issues[0]?.path[0]
  if (field === 'price') throw new RequestError(400, 'Reload Safe to use the new purchase price field.')
  if (field === 'revision') throw new RequestError(400, 'A valid watch revision is required.')
  if (field === 'acquired' || field === 'sold')
    throw new RequestError(400, 'Enter a calendar date in YYYY-MM-DD format.')
  if (field === 'status') throw new RequestError(400, 'Choose a valid section.')
  const label = fields[field as Field]
  throw new RequestError(400, label ? `Check the value for ${label}.` : 'Invalid watch details.')
}

function revision(req: Request) {
  const value = req.get('if-match') ?? ''
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new RequestError(400, 'A valid watch revision is required in If-Match.')
  }
  return Number(value)
}

function configuredOrigin(value: string) {
  if (!value) return
  const url = new URL(value)
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    throw new Error('APP_ORIGIN must be an HTTP or HTTPS origin.')
  }
  return url.origin
}

const errors: ErrorRequestHandler = (error, req, res, _next) => {
  if (res.headersSent) {
    res.destroy()
    return
  }
  if (error instanceof RequestError) {
    res.status(error.status).json({ error: error.message })
    return
  }
  // Body-parser and URL decoding errors may include private input.
  const status = error.status
  if (status === 413)
    res.status(413).json({
      error: req.is(uploadTypes)
        ? `Photos must be ${limits.photoSize} or smaller.`
        : 'Request too large.',
    })
  else if (status === 415) res.status(415).json({ error: 'Unsupported request encoding.' })
  else if (status === 400) res.status(400).json({ error: 'Invalid request.' })
  else res.status(500).json({ error: 'Safe could not complete the request.' })
}

export function createApp(dataDir: string, appOrigin = '') {
  const origin = configuredOrigin(appOrigin)
  const catalogue = openCatalogue(dataDir)
  const app = express()
  app.disable('x-powered-by')
  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Referrer-Policy': 'no-referrer',
    })
    next()
  })

  const api = express.Router()
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store')
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      // Non-browser clients may omit Origin. Every write also requires either
      // application/json or If-Match, which cannot be sent by a cross-site form.
      const source = req.get('origin')
      const site = req.get('sec-fetch-site')
      const expected = origin ?? `${req.protocol}://${req.get('host')}`
      if ((source !== undefined && source !== expected) || (site && site !== 'same-origin')) {
        throw new RequestError(403, 'Cross-origin changes are not allowed.')
      }
    }
    next()
  })
  for (const name of ['id', 'photoId']) {
    api.param(name, (_req, _res, next, value) => {
      if (!uuid.safeParse(value).success) throw new RequestError(400, 'Invalid identifier.')
      next()
    })
  }

  const json = express.json({ limit: '160kb', inflate: false })
  const raw = express.raw({ type: uploadTypes, limit: limits.photoBytes, inflate: false })

  api.get('/health', (_req, res) => {
    res.json({ ok: true })
  })

  api.get('/watches', (_req, res) => {
    res.json(catalogue.list())
  })

  api.post('/watches', json, (req, res) => {
    const token = req.get('Idempotency-Key')
    if (token !== undefined && !/^[0-9a-f]{32}$/.test(token))
      throw new RequestError(400, 'Invalid save key.')
    res.status(201).json(catalogue.create({ ...emptySale, ...jsonBody(req, input) }, token))
  })

  api.put('/watches/:id', json, (req, res) => {
    const { revision, ...details } = jsonBody(req, update)
    res.json(catalogue.update(req.params.id, revision, details))
  })

  api.delete('/watches/:id', (req, res) => {
    catalogue.remove(req.params.id, revision(req))
    res.status(204).end()
  })

  api.post('/watches/:id/photos', raw, async (req, res) => {
    const { id } = req.params
    const expected = revision(req)
    const type = req.is(uploadTypes)
    if (!type) throw new RequestError(415, 'Choose a JPEG, PNG or WebP photo.')
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new RequestError(400, 'Empty photo.')
    catalogue.checkUpload(id, expected)
    const { image, thumbnail } = await normalizePhoto(req.body, type)
    res.json(catalogue.addPhoto(id, expected, image, thumbnail))
  })

  api.put('/watches/:id/photos/:photoId/cover', (req, res) => {
    res.json(catalogue.setCover(req.params.id, revision(req), req.params.photoId))
  })

  api.delete('/watches/:id/photos/:photoId', (req, res) => {
    res.json(catalogue.removePhoto(req.params.id, revision(req), req.params.photoId))
  })

  api.get('/photos/:photoId', (req, res) => {
    const bytes = catalogue.photo(req.params.photoId, req.query.size === 'thumb')
    res.type('image/webp').send(bytes)
  })

  api.use((_req, res) => {
    res.status(404).json({ error: 'API route not found.' })
  })
  app.use('/api', api)
  const dist = resolve(import.meta.dirname, '../dist')
  app.use(express.static(dist))
  app.get(/.*/, (req, res, next) => {
    if (!routeFor(req.path)) return next()
    res.sendFile('index.html', { root: dist })
  })
  app.use((_req, res) => {
    res.status(404).end()
  })
  app.use(errors)
  return { app, close: catalogue.close }
}
