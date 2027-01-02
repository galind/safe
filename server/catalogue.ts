import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync, type SQLOutputValue } from 'node:sqlite'
import { isDeepStrictEqual } from 'node:util'
import {
  emptySale,
  fields,
  fixedChoices,
  hasSale,
  limits,
  type Sale,
  type Watch,
  type WatchInput,
} from '../shared/model.ts'
import { choiceKey, cleanChoice, suggestions, type ChoiceField } from '../shared/choices.ts'
import { RequestError } from './errors.ts'
import { upgradeWatch } from './upgrade.ts'

// Never load image blobs when listing watches or checking a revision.
const selectWatch = `
  SELECT id, details, revision, createdAt, updatedAt,
    (SELECT json_group_array(id ORDER BY position) FROM photos WHERE watchId = watches.id) AS photos
  FROM watches`

// Supply the new fields on read without rewriting existing EUR records or their revisions.
function detailsOf(row: Record<string, SQLOutputValue>): WatchInput {
  return { ...emptySale, ...JSON.parse(row.details as string) }
}

function toWatch(row: Record<string, SQLOutputValue>): Watch {
  return {
    ...detailsOf(row),
    id: row.id as string,
    revision: row.revision as number,
    createdAt: row.createdAt as string,
    updatedAt: row.updatedAt as string,
    photos: JSON.parse(row.photos as string),
  }
}

export function openCatalogue(dataDir: string) {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(join(dataDir, 'safe.sqlite'), { timeout: 5000 })
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA secure_delete = ON;
    CREATE TABLE IF NOT EXISTS watches (
      id TEXT PRIMARY KEY,
      details TEXT NOT NULL CHECK (json_valid(details)),
      revision INTEGER NOT NULL CHECK (revision > 0),
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS creates (
      token TEXT PRIMARY KEY,
      watchId TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS photos (
      id TEXT PRIMARY KEY,
      watchId TEXT NOT NULL REFERENCES watches(id) ON DELETE CASCADE,
      position INTEGER NOT NULL,
      thumbnail BLOB NOT NULL,
      image BLOB NOT NULL,
      UNIQUE(watchId, position)
    ) STRICT;
  `)

  const byId = db.prepare(selectWatch + ' WHERE id = ?')
  function getWatch(id: string): Watch {
    const row = byId.get(id)
    if (!row) throw new RequestError(404, 'Watch not found.')
    return toWatch(row)
  }

  function current(id: string, revision: number) {
    const watch = getWatch(id)
    if (watch.revision !== revision) {
      throw new RequestError(409, 'This watch has changed. Refresh before trying again.')
    }
    return watch
  }

  // All work here is synchronous. In particular, finish decoding uploads before
  // taking the write lock and check the revision again after acquiring it.
  function transaction<T>(operation: () => T): T {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = operation()
      db.exec('COMMIT')
      return result
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK')
      throw error
    }
  }

  // Missing priceCents identifies the pre-EUR format. A JSON null is already
  // upgraded. Keep watch IDs, revisions, dates, retry tokens and photos intact.
  transaction(() => {
    const old = db.prepare(
      "SELECT id, details FROM watches WHERE json_type(details, '$.priceCents') IS NULL",
    )
    const save = db.prepare('UPDATE watches SET details = ? WHERE id = ?')
    for (const row of old.all()) {
      save.run(JSON.stringify(upgradeWatch(JSON.parse(row.details as string))), row.id)
    }
  })

  const savedNames = db.prepare(`
    SELECT details ->> 'brand' AS brand, details ->> 'material' AS material,
           details ->> 'seller' AS seller FROM watches ORDER BY rowid DESC`)

  function prepareDetails(input: WatchInput, original?: Watch) {
    if (input.status !== 'archive' && hasSale(input)) {
      throw new RequestError(400, 'Sale details are only available in Archive.')
    }
    if (input.sold && input.sold < input.acquired) {
      throw new RequestError(400, 'Sale date cannot be before purchase date.')
    }
    // A client may already be a calendar day ahead of the server (up to UTC+14).
    const latest = new Date(Date.now() + 14 * 3600_000).toISOString().slice(0, 10)
    if (input.sold > latest) throw new RequestError(400, 'Sale date cannot be in the future.')
    for (const field of ['condition', 'box', 'papers'] as const) {
      const value = input[field]
      if (value && value !== original?.[field] && !fixedChoices[field].includes(value)) {
        throw new RequestError(400, `Check the value for ${fields[field]}.`)
      }
    }
    // Resolve typed names inside the write transaction, even if another tab
    // saved the same option with different capitalization since the form opened.
    const changed = (['brand', 'material', 'seller'] as const).filter(
      (key) => input[key] !== original?.[key],
    )
    if (!changed.length) return
    const names = suggestions(savedNames.all() as Pick<WatchInput, ChoiceField>[])
    for (const field of changed) {
      const value = input[field]
      input[field] = names[field].get(choiceKey(value)) ?? cleanChoice(value)
    }
  }

  function edit(id: string, revision: number, operation: (watch: Watch) => void): Watch {
    return transaction(() => {
      operation(current(id, revision))
      db.prepare('UPDATE watches SET revision = revision + 1, updatedAt = ? WHERE id = ?').run(
        new Date().toISOString(),
        id,
      )
      return getWatch(id)
    })
  }

  function checkCapacity(watch: Watch) {
    if (watch.photos.length >= limits.photos) {
      throw new RequestError(400, `A watch can have up to ${limits.photos} photos.`)
    }
  }

  return {
    close: () => db.close(),

    list() {
      return db
        .prepare(selectWatch + ' ORDER BY rowid DESC')
        .all()
        .map(toWatch)
    },

    create(input: WatchInput, token?: string): Watch {
      return transaction(() => {
        prepareDetails(input)
        // Remember only opaque IDs, including after deletion. A late retry must
        // never bring a deleted watch back or overwrite a later edit.
        if (token) {
          const prior = db.prepare('SELECT watchId FROM creates WHERE token = ?').get(token)
          if (prior) {
            const row = byId.get(prior.watchId)
            if (!row || row.revision !== 1 || !isDeepStrictEqual(detailsOf(row), input))
              throw new RequestError(
                409,
                'This save already succeeded. Close to reload your collection.',
              )
            return toWatch(row)
          }
        }
        const id = randomUUID()
        const now = new Date().toISOString()
        db.prepare(
          'INSERT INTO watches (id, details, revision, createdAt, updatedAt) VALUES (?, ?, 1, ?, ?)',
        ).run(id, JSON.stringify(input), now, now)
        if (token) db.prepare('INSERT INTO creates (token, watchId) VALUES (?, ?)').run(token, id)
        return { ...input, id, revision: 1, createdAt: now, updatedAt: now, photos: [] }
      })
    },

    update(id: string, revision: number, values: Omit<WatchInput, keyof Sale> & Partial<Sale>) {
      return edit(id, revision, (watch) => {
        // Old clients omit these keys. Only explicit blanks should erase a recorded sale.
        const { sold, salePriceCents, soldVia } = watch
        const input = { sold, salePriceCents, soldVia, ...values }
        prepareDetails(input, watch)
        db.prepare('UPDATE watches SET details = ? WHERE id = ?').run(JSON.stringify(input), id)
      })
    },

    remove(id: string, revision: number) {
      transaction(() => {
        current(id, revision)
        db.prepare('DELETE FROM watches WHERE id = ?').run(id)
      })
    },

    checkUpload(id: string, revision: number) {
      checkCapacity(current(id, revision))
    },

    addPhoto(id: string, revision: number, image: Buffer, thumbnail: Buffer) {
      return edit(id, revision, (watch) => {
        checkCapacity(watch)
        db.prepare(
          `
          INSERT INTO photos (id, watchId, position, image, thumbnail)
          SELECT ?, ?, coalesce(max(position) + 1, 0), ?, ? FROM photos WHERE watchId = ?
        `,
        ).run(randomUUID(), id, image, thumbnail, id)
      })
    },

    setCover(id: string, revision: number, photoId: string) {
      return edit(id, revision, () => {
        // Move only the selected photo to the front, preserving the rest of the gallery.
        const result = db
          .prepare(
            `
          UPDATE photos SET position = (SELECT min(position) - 1 FROM photos WHERE watchId = ?)
          WHERE watchId = ? AND id = ?
        `,
          )
          .run(id, id, photoId)
        if (!result.changes) throw new RequestError(404, 'Photo not found.')
      })
    },

    removePhoto(id: string, revision: number, photoId: string) {
      return edit(id, revision, () => {
        const result = db.prepare('DELETE FROM photos WHERE watchId = ? AND id = ?').run(id, photoId)
        if (!result.changes) throw new RequestError(404, 'Photo not found.')
      })
    },

    photo(photoId: string, thumbnail: boolean) {
      const query = thumbnail
        ? 'SELECT thumbnail AS bytes FROM photos WHERE id = ?'
        : 'SELECT image AS bytes FROM photos WHERE id = ?'
      const row = db.prepare(query).get(photoId)
      if (!row) throw new RequestError(404, 'Photo not found.')
      return Buffer.from(row.bytes as Uint8Array)
    },
  }
}
