import { test as base, expect, type Page } from '@playwright/test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { createApp } from '../server/app.ts'
import sharp from 'sharp'

const test = base.extend<{ url: string }>({
  url: async ({}, use) => {
    const dir = mkdtempSync(join(tmpdir(), 'safe-browser-'))
    const { app, close } = createApp(dir)
    const server = app.listen(0, '127.0.0.1')
    try {
      await once(server, 'listening')
      const address = server.address()
      if (!address || typeof address === 'string') throw Error('Missing local server')
      await use('http://127.0.0.1:' + address.port)
    } finally {
      server.closeAllConnections()
      await new Promise<void>((done) => server.close(() => done()))
      close()
      rmSync(dir, { recursive: true, force: true })
    }
  },
})
const sample = {
  name: 'example.webp',
  mimeType: 'image/webp',
  buffer: readFileSync('tests/fixtures/first-watch.webp'),
}

async function newWatch(page: Page, url: string, model = 'Automatic') {
  await page.goto(url)
  await page.getByRole('button', { name: 'open the full editor' }).click()
  await page.getByLabel('Brand *').fill('Example')
  await page.getByLabel('Model *').fill(model)
}

test('save photos, change the cover, edit, move through all sections and delete', async ({
  page,
  url,
}, info) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url)
  await expect(page.getByRole('heading', { name: 'Add your first watch' })).toBeVisible()
  await page.screenshot({ scale: 'css', path: info.outputPath('empty.png') })
  await button('open the full editor').click()
  await page.getByLabel('Brand *').fill('Élan')
  await page.getByLabel('Model *').fill('Série 1')
  await page.getByLabel('Reference').fill('ABC-123')
  await page.getByLabel('Select photos').setInputFiles([
    sample,
    {
      name: 'other.png',
      mimeType: 'image/png',
      buffer: await sharp({ create: { width: 500, height: 400, channels: 3, background: '#344735' } })
        .png()
        .toBuffer(),
    },
  ])
  await page.getByText('Case', { exact: true }).click()
  await page.getByLabel('Diameter (mm)').fill('39.5')
  await page.getByText('Ownership', { exact: true }).click()
  await page.getByLabel('Serial number').fill('PRIVATE-42')
  await page.getByRole('combobox', { name: 'Box', exact: true }).selectOption('Original')
  await page.getByLabel('Purchase date').fill('2025-01-19')
  await page.locator('summary').filter({ hasText: 'Notes' }).click()
  await page.locator('textarea[name=notes]').fill('Family watch')
  await button('Save watch').click()
  await expect(button('Photo 2')).toBeVisible()
  await expect(page.getByText('39.5 mm')).toBeVisible()
  await expect(page.getByText('Family watch')).toBeVisible()
  await page.screenshot({ scale: 'css', path: info.outputPath('details.png') })
  await button('View full photo').click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Full photo' })).not.toBeVisible()
  await expect(button('Edit')).toBeVisible()
  await button('Photo 2').click()
  await button('Set as cover').click()
  await expect(button('Set as cover')).toHaveCount(0)
  await expect(button('Edit')).toBeEnabled()
  await button('Edit').click()
  await page.getByLabel('Model *').fill('Série 2')
  await button('Save changes').click()
  await expect(page.getByRole('heading', { name: 'Série 2' })).toBeVisible()
  const section = page.getByRole('combobox', { name: 'Section' })
  await section.selectOption('archive')
  await expect(page.getByRole('button', { name: 'Archive 1' })).toHaveAttribute('aria-pressed', 'true')
  await section.selectOption('wishlist')
  await expect(page.getByRole('button', { name: 'Wishlist 1' })).toHaveAttribute('aria-pressed', 'true')
  await section.selectOption('collection')
  await expect(page.getByRole('button', { name: 'Collection 1' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await button('Back to Collection').click()
  await page.reload()
  const card = page.locator('.card')
  await expect(card).toContainText('Série 2')
  await expect(page.locator('body')).not.toContainText('PRIVATE-42')
  const [stored] = await (await page.request.get(url + '/api/watches')).json()
  expect(stored).toMatchObject({
    diameter: '39.5',
    serial: 'PRIVATE-42',
    acquired: '2025-01-19',
    box: 'Original',
    notes: 'Family watch',
  })
  await expect(card.locator('img')).toHaveAttribute(
    'src',
    '/api/photos/' + stored.photos[0] + '?size=thumb',
  )
  await button('Search watches').click()
  await page.getByRole('textbox').fill('wrong')
  await expect(page.getByText('No matches')).toBeVisible()
  await page.getByRole('textbox').fill('elan abc123')
  await card.click()
  await expect(page.getByText('PRIVATE-42')).toBeVisible()
  page.once('dialog', (d) => d.accept())
  await button('Remove photo').click()
  await expect(button('Photo 2')).toHaveCount(0)
  page.once('dialog', (d) => d.accept())
  await button('Delete watch').click()
  await expect(page.getByText('Add your first watch', { exact: true })).toBeVisible()
  expect(await (await page.request.get(url + '/api/watches')).json()).toEqual([])
  expect(errors).toEqual([])
})

test('photo failure keeps the record and stale changes cannot overwrite newer edits', async ({
  page,
  url,
}) => {
  await newWatch(page, url)
  const invalid = { name: 'invalid.jpeg', mimeType: 'image/jpeg', buffer: Buffer.from('bad') }
  const picker = page.getByLabel('Select photos')
  await picker.setInputFiles(invalid)
  await page.getByRole('button', { name: 'Save watch' }).click()
  await expect(page.getByRole('alert')).toContainText('Watch saved. One photo')
  await expect(page.getByText('No photo', { exact: true })).toBeVisible()
  await picker.setInputFiles([sample, invalid, sample])
  await expect(page.getByRole('alert')).toContainText('Watch saved. 2 photos')
  await expect(page.getByText('Cover', { exact: true })).toBeVisible()
  await picker.setInputFiles(sample)
  await expect(page.getByRole('button', { name: 'Photo 2' })).toBeVisible()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByLabel('Model *').fill('Stale value')
  const [watch] = await (await page.request.get(url + '/api/watches')).json()
  const update = await page.request.put(url + '/api/watches/' + watch.id, {
    data: { ...watch, model: 'Newer value' },
  })
  expect(update.ok()).toBe(true)
  await page.getByText('Save changes').click()
  await expect(page.getByRole('alert')).toContainText('changed elsewhere')
  page.once('dialog', (d) => d.accept())
  await page.getByText('Cancel').click()
  await expect(page.locator('.card')).toContainText('Newer value')
})

test('a lost upload reply prompts a check before adding the same photo again', async ({ page, url }) => {
  await newWatch(page, url)
  await page.getByLabel('Select photos').setInputFiles(sample)
  await page.route('**/api/watches/*/photos', async (route) => {
    // WebKit doesn't expose a File request body to route.fetch().
    const reply = await route.fetch({ postData: sample.buffer })
    expect(reply.status()).toBe(200)
    await route.abort()
  })
  await page.getByRole('button', { name: 'Save watch' }).click()
  await expect(page.getByRole('alert')).toContainText('Refresh to check which photos were added')
  await page.reload()
  await page.locator('.card').click()
  await expect(page.getByText('Cover', { exact: true })).toBeVisible()
})

test('a concurrent edit during the first upload offers recovery from the watch view', async ({
  page,
  url,
}) => {
  await newWatch(page, url)
  await page.getByLabel('Select photos').setInputFiles(sample)
  await page.route('**/api/watches/*/photos', async (route) => {
    const watchUrl = route
      .request()
      .url()
      .replace(/\/photos$/, '')
    const updated = await page.request.put(watchUrl, {
      data: { brand: 'Example', model: 'Updated', revision: 1 },
    })
    expect(updated.ok()).toBe(true)
    await route.continue()
  })
  await page.getByRole('button', { name: 'Save watch' }).click()
  await expect(page.getByRole('alert')).toContainText('Return to the list')
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: 'Back to Collection' }).click()
  await expect(page.locator('.card')).toContainText('Updated')
  await expect(page.locator('.placeholder')).toHaveCount(1)
})

test('photographs and placeholder dials, long names and narrow screens', async ({ page, url }, info) => {
  for (const [brand, model, reference, year] of [
    ['Lumière', 'Régulateur', 'R 39', '1999'],
    ['Meridian', 'Field GMT', '175/1', '2006'],
    ['North', 'Sector', 'S-29', '1938'],
    ['Arden', 'Classique', 'A-42', '1964'],
  ]) {
    const w = await (
      await page.request.post(url + '/api/watches', {
        data: { brand, model, reference, year, status: 'collection' },
      })
    ).json()
    if (brand === 'Arden') {
      const photo = await page.request.post(url + '/api/watches/' + w.id + '/photos', {
        headers: { 'Content-Type': 'image/webp', 'If-Match': String(w.revision) },
        data: sample.buffer,
      })
      expect(photo.ok()).toBeTruthy()
    }
  }
  await page.goto(url)
  await expect(page.locator('.card')).toHaveCount(4)
  await expect(page.locator('.brand')).toHaveCSS('font-family', /Georgia/)
  await expect(page.locator('.card strong').first()).toHaveCSS('font-family', /Georgia/)
  await expect(page.locator('.stamp').first()).toHaveCSS('font-family', /monospace/)
  const columns = await page
    .locator('.card')
    .evaluateAll((cards) => new Set(cards.map((card) => card.getBoundingClientRect().left)).size)
  expect(columns).toBe(info.project.name === 'phone' ? 1 : 2)
  await page
    .locator('.card img')
    .evaluateAll((images: HTMLImageElement[]) => Promise.all(images.map((img) => img.decode())))
  await page.screenshot({ scale: 'css', path: info.outputPath('grid.png'), fullPage: true })
  await expect(page.locator('.placeholder')).toHaveCount(3)
  const card = page.locator('.card').filter({ hasText: 'Field GMT' })
  await expect(card.locator('.plate')).toHaveText('03')
  await page.keyboard.press('/')
  await page.getByRole('textbox').fill('175/1')
  await expect(page.locator('.card')).toHaveCount(1)
  await expect(card.locator('.plate')).toHaveText('03')
  await page.keyboard.press('Escape')
  await expect(page.locator('.card')).toHaveCount(4)
  await card.click()
  await expect(page.getByRole('heading', { name: 'Field GMT' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(card).toBeFocused()
  await page.request.post(url + '/api/watches', {
    data: {
      brand: 'A'.repeat(200),
      model: 'M'.repeat(200),
      reference: 'R'.repeat(200),
      year: 'Y'.repeat(200),
    },
  })
  await page.reload()
  await expect(page.locator('.card')).toHaveCount(5)
  await page.setViewportSize({ width: 320, height: 680 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await page.getByText('Add watch', { exact: true }).click()
  await expect(page.getByLabel('Brand *')).toBeFocused()
  expect(await page.locator('dialog[open]').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
})

test('a lost create reply followed by a newer edit and retry leaves one updated watch', async ({
  page,
  url,
}) => {
  await newWatch(page, url, 'First')
  await page.route(
    '**/api/watches',
    async (route) => {
      const reply = await route.fetch()
      expect(reply.status()).toBe(201)
      await route.abort()
    },
    { times: 1 },
  )
  await page.getByRole('button', { name: 'Save watch' }).click()
  await expect(page.getByRole('alert')).toContainText('Could not reach')
  const [watch] = await (await page.request.get(url + '/api/watches')).json()
  const changed = await page.request.put(url + '/api/watches/' + watch.id, {
    data: { ...watch, model: 'Updated' },
  })
  expect(changed.ok()).toBeTruthy()
  await page.getByRole('button', { name: 'Save watch' }).click()
  await expect(page.getByRole('alert')).toContainText('already succeeded')
  page.once('dialog', (d) => d.accept())
  await page.getByText('Cancel').click()
  await expect(page.locator('.card')).toHaveCount(1)
  await expect(page.locator('.card')).toContainText('Updated')
})

test('first drawer saves inline, keeps drafts per section and opens the full editor with those values', async ({
  page,
  url,
}) => {
  await page.goto(url)
  const entry = page.locator('.entry')
  const brand = entry.getByLabel('Brand')
  const model = entry.getByLabel('Model')
  await brand.fill('Arden')
  await model.fill('Classique')
  await page.getByRole('button', { name: 'Wishlist 0' }).click()
  await expect(brand).toHaveValue('')
  await brand.fill('North')
  await model.fill('Sector')
  await entry.getByRole('button', { name: 'Add watch' }).click()
  await expect(page.getByRole('heading', { name: 'Sector' })).toBeVisible()
  await page.getByRole('button', { name: 'Collection 0' }).click()
  await expect(brand).toHaveValue('Arden')
  await expect(model).toHaveValue('Classique')
  await model.clear()
  await model.press('/')
  await expect(model).toHaveValue('/')
  await expect(model).toBeFocused()
  await model.fill('Classique')
  await entry.getByText('open the full editor').click()
  const editor = page.getByRole('dialog', { name: 'Add watch' })
  await expect(editor.getByLabel('Brand *')).toHaveValue('Arden')
  await expect(editor.getByLabel('Model *')).toHaveValue('Classique')
  await editor.getByLabel('Model *').fill('Changed')
  page.once('dialog', (d) => d.dismiss())
  await page.keyboard.press('Escape')
  await expect(editor.getByLabel('Model *')).toHaveValue('Changed')
  await editor.getByLabel('Model *').fill('Classique')
  await editor.getByLabel('Select photos').setInputFiles(sample)
  await editor.getByRole('button', { name: 'Remove example.webp' }).click()
  await editor.getByRole('button', { name: 'Cancel' }).click()
  await expect(editor).toHaveCount(0)
  await expect(brand).toHaveValue('Arden')
  await model.press('Enter')
  await expect(page.getByRole('heading', { name: 'Classique' })).toBeVisible()
  await page.reload()
  await expect(page.locator('.card')).toContainText('Classique')
  await expect(page.getByRole('button', { name: 'Wishlist 1' })).toBeVisible()
})

test('inline add safely retries a lost reply without creating a second watch', async ({ page, url }) => {
  await page.goto(url)
  const entry = page.locator('.entry')
  await entry.getByLabel('Brand').fill('Meridian')
  await entry.getByLabel('Model').fill('Field GMT')
  await page.route(
    '**/api/watches',
    async (route) => {
      const reply = await route.fetch()
      expect(reply.status()).toBe(201)
      await route.abort()
    },
    { times: 1 },
  )
  const submit = entry.getByRole('button', { name: 'Add watch' })
  await submit.click()
  await expect(entry.getByRole('alert')).toContainText('Could not reach')
  await expect(entry.getByRole('alert')).toContainText('Retry in this form')
  await submit.click()
  await expect(page.getByRole('heading', { name: 'Field GMT' })).toBeVisible()
  await page.reload()
  await expect(page.locator('.card')).toHaveCount(1)
})
