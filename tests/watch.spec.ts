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
  await page.goto(url + '/collection')
  await page.getByRole('button', { name: 'Add watch' }).click()
  await page.getByLabel('Brand *').fill('Example')
  await page.getByLabel('Model *').fill(model)
}

async function expectNoHorizontalOverflow(page: Page) {
  // The available width excludes any space reserved for a vertical scrollbar.
  const [scrollWidth, clientWidth] = await page.evaluate(() => {
    const root = document.documentElement
    return [root.scrollWidth, root.clientWidth]
  })
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth)
}

test('Back and Forward restore sections, the search and the selected drawer', async ({ page, url }) => {
  for (const model of ['Field GMT', 'Automatic']) {
    await page.request.post(url + '/api/watches', {
      data: { brand: 'Example', model, status: 'wishlist' },
    })
  }
  await page.goto(url + '/collection')
  await expect(page).toHaveURL(url + '/collection')
  const wishlist = page.getByRole('link', { name: 'Wishlist 2' })
  await expect(wishlist).toHaveAttribute('href', '/wishlist')
  await wishlist.click()
  await expect(page).toHaveURL(url + '/wishlist')
  await expect(wishlist).toHaveAttribute('aria-current', 'page')
  await page.keyboard.press('/')
  const search = page.getByRole('textbox', { name: 'Search wishlist' })
  // A history write per character would prevent further navigation in WebKit.
  await search.pressSequentially('a'.repeat(110))
  await expect(search).toHaveValue('a'.repeat(110))
  await search.fill('GMT')
  await expect(page).toHaveURL(url + '/wishlist')
  await expect(page.locator('.card')).toHaveCount(1)
  const card = page.getByRole('link', { name: /Field GMT/ })
  const href = await card.getAttribute('href')
  expect(href).toMatch(/^\/watches\/[\da-f-]+$/)
  await card.click()
  await expect(page).toHaveURL(url + href)
  await expect(page).toHaveTitle('Example Field GMT · Safe')
  await page.goBack()
  await expect(search).toHaveValue('GMT')
  await expect(card).toBeFocused()
  await page.goBack()
  await expect(page).toHaveURL(url + '/collection')
  await expect(page.getByRole('heading', { name: 'Add your first watch' })).toBeVisible()
  await page.goForward()
  await expect(search).toHaveValue('GMT')
  await page.goForward()
  await expect(page.getByRole('heading', { name: 'Field GMT' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('link', { name: 'Back to Wishlist' })).toHaveAttribute('href', '/wishlist')
  await page.getByRole('link', { name: 'Back to Wishlist' }).click()
  await expect(search).toHaveValue('GMT')
  await search.fill('Automatic')
  await page.goBack()
  await expect(page).toHaveURL(url + '/collection')
  await page.goForward()
  await expect(search).toHaveValue('Automatic')
  await page.reload()
  await expect(search).toHaveValue('Automatic')
  await expect(page.locator('.card')).toHaveCount(1)
})

test('a direct watch link follows moves and handles a deleted record', async ({ page, url }) => {
  const { id } = await (
    await page.request.post(url + '/api/watches', {
      data: { brand: 'Example', model: 'Automatic', status: 'wishlist' },
    })
  ).json()
  const watch = url + '/watches/' + id
  await page.goto(watch)
  await page.getByRole('combobox', { name: 'Move watch to' }).selectOption('archive')
  await page.getByRole('button', { name: 'Archive watch' }).click()
  await expect(page.getByRole('link', { name: 'Back to Archive' })).toBeVisible()
  await expect(page).toHaveURL(watch)
  await page.reload()
  await page.getByRole('link', { name: 'Back to Archive' }).click()
  await expect(page).toHaveURL(url + '/archive')
  await page.getByRole('link', { name: /Automatic/ }).click()
  await expect(page).toHaveURL(watch)
  page.once('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: 'Delete watch' }).click()
  await expect(page).toHaveURL(url + '/archive')
  await page.goto(watch + '/edit')
  await expect(page.getByRole('heading', { name: 'Watch not found' })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('link', { name: 'Go to Collection' }).click()
  await expect(page).toHaveURL(url + '/collection')
})

test('editor paths support reload, discard protection and returning to the saved record', async ({
  page,
  url,
}) => {
  await page.goto(url + '/archive/new')
  await page.getByLabel('Brand *').fill('Example')
  await page.getByLabel('Model *').fill('Automatic')
  await page.getByRole('button', { name: 'Save watch' }).click()
  await expect(page.getByRole('link', { name: 'Back to Archive' })).toBeVisible()
  const watch = page.url()
  await page.getByRole('button', { name: 'Edit watch', exact: true }).click()
  await expect(page).toHaveURL(watch + '/edit')
  await page.reload()
  const model = page.getByLabel('Model *')
  await expect(model).toHaveValue('Automatic')
  await model.fill('Hand wound')
  page.once('dialog', (dialog) => dialog.dismiss())
  await page.goBack()
  await expect(page).toHaveURL(watch + '/edit')
  await expect(model).toHaveValue('Hand wound')
  page.once('dialog', (dialog) => dialog.accept())
  await page.goBack()
  await expect(page).toHaveURL(watch)
  await expect(page.getByRole('heading', { name: 'Automatic' })).toBeVisible()
  await page.goForward()
  await expect(model).toHaveValue('Automatic')
  await model.fill('Updated')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page).toHaveURL(watch)
  await expect(page.getByRole('heading', { name: 'Updated' })).toBeVisible()
})

test('Back during a save keeps the editor in place until the watch opens', async ({ page, url }) => {
  await newWatch(page, url)
  const save = Promise.withResolvers<void>()
  await page.route('**/api/watches', async (route) => {
    await save.promise
    await route.continue()
  })
  await page.getByRole('button', { name: 'Save watch' }).click()
  await expect(page.getByRole('button', { name: 'Saving…' })).toBeDisabled()
  await page.goBack()
  await expect(page).toHaveURL(url + '/collection/new')
  await expect(page.getByLabel('Model *')).toHaveValue('Automatic')
  save.resolve()
  await expect(page.getByRole('heading', { name: 'Automatic' })).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(url + '/collection')
  await expect(page.locator('.card')).toHaveCount(1)
})

test('save photos, change the cover, edit, move through all sections and delete', async ({
  page,
  url,
}, info) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url + '/collection')
  await expect(page.getByRole('heading', { name: 'Add your first watch' })).toBeVisible()
  await page.screenshot({ scale: 'css', path: info.outputPath('empty.png') })
  await button('Add watch').click()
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
  await page.getByText('Specifications', { exact: true }).click()
  await page.getByLabel('Case material').fill('Yellow gold')
  await page.getByLabel('Case diameter (mm)').fill('39.5')
  await page.getByText('Purchase', { exact: true }).click()
  await page.getByLabel('Price paid').fill('1850')
  await page.getByLabel('Serial number').fill('PRIVATE-42')
  await page.getByText('Box and papers', { exact: true }).click()
  await page.getByRole('combobox', { name: 'Box', exact: true }).selectOption('Original')
  await page.getByLabel('Purchase date').fill('2025-01-19')
  await page.locator('summary').filter({ hasText: 'Notes' }).click()
  await page.locator('textarea[name=notes]').fill('Family watch')
  await button('Save watch').click()
  await expect(button('Photo 2')).toBeVisible()
  await expect(page.getByText('Cover', { exact: true })).toBeVisible()
  await expect(page.getByText('39.5 mm')).toBeVisible()
  await expect(page.getByText('1.850,00 €')).toBeVisible()
  await expect(page.getByText('Family watch')).toBeVisible()
  await page.screenshot({ scale: 'css', path: info.outputPath('details.png') })
  const detail = page.url()
  const [{ photos }] = await (await page.request.get(url + '/api/watches')).json()
  await button('View full photo').click()
  await expect(page).toHaveURL(detail + '/photos/' + photos[0])
  await page.keyboard.press('ArrowRight')
  await expect(page).toHaveURL(detail + '/photos/' + photos[1])
  await page.goBack()
  await expect(page).toHaveURL(detail)
  await expect(button('Photo 2')).toHaveAttribute('aria-pressed', 'true')
  await page.goForward()
  await page.reload()
  const viewer = page.getByRole('dialog', { name: 'Full photo' })
  await expect(viewer.getByRole('img')).toHaveAttribute('src', '/api/photos/' + photos[1])
  await page.keyboard.press('Escape')
  await expect(viewer).not.toBeVisible()
  await expect(page).toHaveURL(detail)
  await expect(button('Edit watch')).toBeVisible()
  await button('Edit watch').click()
  await button('Cancel').click()
  await expect(button('Photo 2')).toHaveAttribute('aria-pressed', 'true')
  await button('Set as cover').click()
  await expect(button('Set as cover')).toHaveCount(0)
  await expect(button('Edit watch')).toBeEnabled()
  await button('Edit watch').click()
  await page.getByLabel('Model *').fill('Série 2')
  await button('Save changes').click()
  await expect(page.getByRole('heading', { name: 'Série 2' })).toBeVisible()
  const section = page.getByRole('combobox', { name: 'Move watch to' })
  await section.selectOption('archive')
  await page.getByRole('button', { name: 'Archive watch' }).click()
  await expect(page.getByRole('link', { name: 'Archive 1' })).toHaveAttribute('aria-current', 'location')
  await section.selectOption('wishlist')
  await expect(page.getByRole('link', { name: 'Wishlist 1' })).toHaveAttribute(
    'aria-current',
    'location',
  )
  await section.selectOption('collection')
  await expect(page.getByRole('link', { name: 'Collection 1' })).toHaveAttribute(
    'aria-current',
    'location',
  )
  await page.getByRole('link', { name: 'Back to Collection' }).click()
  await page.reload()
  const card = page.locator('.card')
  await expect(card).toContainText('Série 2')
  await expect(page.locator('body')).not.toContainText('PRIVATE-42')
  await expect(page.locator('body')).not.toContainText('1.850,00')
  const [stored] = await (await page.request.get(url + '/api/watches')).json()
  expect(stored).toMatchObject({
    diameter: 39.5,
    priceCents: 185000,
    serial: 'PRIVATE-42',
    acquired: '2025-01-19',
    box: 'Original',
    notes: 'Family watch',
  })
  await expect(card.locator('img')).toHaveAttribute(
    'src',
    '/api/photos/' + stored.photos[0] + '?size=thumb',
  )
  await expect(page.getByPlaceholder('Search by brand, model, year or reference')).toBeVisible()
  await page.getByRole('textbox').fill('wrong')
  await expect(page.getByText('No watches match “wrong”')).toBeVisible()
  await button('Clear search').click()
  await expect(page.getByRole('textbox')).toHaveValue('')
  await expect(page.getByRole('textbox')).toBeFocused()
  await expect(card).toHaveCount(1)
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

test('add the first photo from the empty gallery and remove it again', async ({ page, url }, info) => {
  await newWatch(page, url)
  await page.getByRole('button', { name: 'Save watch' }).click()
  const add = page.getByRole('button', { name: 'Add photos' })
  const stage = page.locator('.stage')
  await expect(stage.getByRole('button', { name: 'Add photos' })).toBeEnabled()
  await page.screenshot({ scale: 'css', path: info.outputPath('no-photo.png') })
  const chooser = page.waitForEvent('filechooser')
  await add.click()
  await (await chooser).setFiles(sample)
  await expect(stage.getByRole('img', { name: 'Example Automatic' })).toBeVisible()
  await expect(page.locator('.rail').getByRole('button', { name: 'Add photos' })).toBeEnabled()
  page.once('dialog', (d) => d.accept())
  await page.getByRole('button', { name: 'Remove photo' }).click()
  await expect(stage.getByRole('button', { name: 'Add photos' })).toBeEnabled()
  await expect(add).toHaveCount(1)
  await page.getByRole('link', { name: 'Back to Collection' }).click()
  await expect(page.locator('.card svg.placeholder')).toBeVisible()
  await expect(page.locator('.card img')).toHaveCount(0)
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
  await expect(page.locator('.stage').getByRole('button', { name: 'Add photos' })).toBeEnabled()
  await picker.setInputFiles([sample, invalid, sample])
  await expect(page.getByRole('alert')).toContainText('Watch saved. 2 photos')
  await expect(page.getByRole('button', { name: 'View full photo' })).toBeVisible()
  await expect(page.getByText('Cover', { exact: true })).toHaveCount(0)
  await picker.setInputFiles(sample)
  await expect(page.getByRole('button', { name: 'Photo 2' })).toBeVisible()
  await page.getByRole('button', { name: 'Edit watch', exact: true }).click()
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
  await expect(page.getByRole('button', { name: 'View full photo' })).toBeVisible()
  await expect(page.getByText('Cover', { exact: true })).toHaveCount(0)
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
  await expect(page.getByRole('button', { name: 'Edit watch', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Add photos' })).toBeDisabled()
  await page.getByRole('link', { name: 'Back to Collection' }).click()
  await expect(page.locator('.card')).toContainText('Updated')
  await expect(page.locator('.placeholder')).toHaveCount(1)
})

test('each section sorts by its own date and remembers its order', async ({ page, url }) => {
  for (const data of [
    { model: 'Recent', acquired: '2024-06-01' },
    { model: 'Early', acquired: '2020-06-01' },
    { model: 'Undated' },
    { status: 'wishlist', model: 'First', acquired: '2024-06-01' },
    { status: 'wishlist', model: 'Last', acquired: '2020-06-01' },
    { status: 'archive', model: 'Later sale', acquired: '2020-01-01', sold: '2024-09-10' },
    { status: 'archive', model: 'Earlier sale', acquired: '2021-01-01', sold: '2022-10-12' },
    { status: 'archive', model: 'No sale', acquired: '2023-02-01' },
  ]) {
    const response = await page.request.post(url + '/api/watches', { data: { brand: 'Arden', ...data } })
    expect(response.ok()).toBe(true)
  }
  const sort = page.getByRole('combobox', { name: 'Sort watches' })
  const models = page.locator('.card strong')
  await page.goto(url + '/collection')
  await expect(sort.locator('option:checked')).toHaveText('Recently purchased')
  await expect(models).toHaveText(['Recent', 'Early', 'Undated'])
  await sort.selectOption('date-asc')
  await expect(models).toHaveText(['Early', 'Recent', 'Undated'])

  await page.getByRole('link', { name: 'Wishlist 2' }).click()
  await expect(sort.locator('option:checked')).toHaveText('Recently added')
  await expect(models).toHaveText(['Last', 'First'])
  await sort.selectOption('date-asc')
  await expect(models).toHaveText(['First', 'Last'])
  await sort.selectOption('brand-asc')

  await page.getByRole('link', { name: 'Archive 3' }).click()
  await expect(sort.locator('option:checked')).toHaveText('Recently sold')
  await expect(models).toHaveText(['Later sale', 'Earlier sale', 'No sale'])
  await sort.selectOption('date-asc')
  await expect(models).toHaveText(['Earlier sale', 'Later sale', 'No sale'])
  await sort.selectOption('year-desc')
  await page.reload()
  await expect(sort).toHaveValue('year-desc')
  await page.getByRole('link', { name: 'Wishlist 2' }).click()
  await expect(sort).toHaveValue('brand-asc')
  await page.getByRole('link', { name: 'Collection 3' }).click()
  await expect(sort).toHaveValue('date-asc')
  await expect(models).toHaveText(['Early', 'Recent', 'Undated'])
  await page.getByRole('link', { name: 'Home', exact: true }).click()
  await expect(sort).toHaveCount(0)
})

test('brand and production year sorts preserve filtered order without numbering watches', async ({
  page,
  url,
}) => {
  for (const [brand, model, year] of [
    ['Élan', 'Series 2', 'c. 1988'],
    ['Élan', 'Series 10', '1930s'],
    ['North', 'Field', '1964–1966'],
    ['Arden', 'Sector', 'Unknown'],
  ]) {
    await page.request.post(url + '/api/watches', { data: { brand, model, year } })
  }
  await page.goto(url + '/collection')
  const sort = page.getByRole('combobox', { name: 'Sort watches' })
  const models = page.locator('.card strong')
  await sort.selectOption('brand-asc')
  await expect(models).toHaveText(['Sector', 'Series 2', 'Series 10', 'Field'])
  await sort.selectOption('brand-desc')
  await expect(models).toHaveText(['Field', 'Series 2', 'Series 10', 'Sector'])
  await sort.selectOption('year-desc')
  await expect(models).toHaveText(['Series 2', 'Field', 'Series 10', 'Sector'])
  await sort.selectOption('year-asc')
  await expect(models).toHaveText(['Series 10', 'Field', 'Series 2', 'Sector'])
  await page.getByRole('textbox').fill('elan')
  await expect(models).toHaveText(['Series 10', 'Series 2'])
  await sort.selectOption('year-desc')
  await expect(models).toHaveText(['Series 2', 'Series 10'])
  await page.getByRole('link', { name: /^Élan Series 10 1930s$/i }).click()
  await expect(sort).toHaveCount(0)
  await expect(page.locator('.record .stamp')).toHaveText('1930s')
  await page.goBack()
  await expect(sort).toHaveValue('year-desc')
  await expect(page.getByRole('textbox')).toHaveValue('elan')
  await expect(models).toHaveText(['Series 2', 'Series 10'])
})

test('opening a filtered watch keeps the catalogue margins and watch label', async ({
  page,
  url,
}, info) => {
  if (info.project.name === 'desktop') await page.setViewportSize({ width: 2560, height: 1328 })
  await page.request.post(url + '/api/watches', {
    data: { brand: 'Arden', model: 'Classique', year: '1964', reference: 'A-42' },
  })
  await page.request.post(url + '/api/watches', { data: { brand: 'North', model: 'Sector' } })
  await page.goto(url + '/collection')
  await page.getByRole('textbox').fill('Arden')
  const grid = await page.locator('.grid').boundingBox()
  const card = page.getByRole('link', { name: /^Arden Classique 1964 · Ref. A-42$/i })
  await expect(card.locator('.stamp')).toHaveText('1964 · Ref. A-42')
  await page.getByRole('button', { name: 'Add watch' }).click()
  await expect(page.locator('.card')).toHaveCount(1)
  await page.getByRole('button', { name: 'Cancel' }).click()
  await card.click()
  const record = page.locator('.record')
  await expect(record.locator('.identity')).toHaveText('ArdenClassique1964 · Ref. A-42')
  await expect(record.locator('.maker')).toHaveCSS('text-transform', 'uppercase')
  await expect(record.locator('.stamp')).toHaveText('1964 · Ref. A-42')
  await expect(record.locator('.stamp')).toHaveCSS('font-family', /monospace/)
  expect(await record.boundingBox()).toMatchObject({ x: grid!.x, width: grid!.width })
})

test('photographs and watch icons, long names and narrow screens', async ({ page, url }, info) => {
  for (const data of [
    { brand: 'Lumière', model: 'Régulateur' },
    { brand: 'Meridian', model: 'Field GMT', reference: '175/1' },
    { brand: 'North', model: 'Sector', year: '1938' },
    {
      brand: 'Arden',
      model: 'Classique',
      reference: 'A-42',
      year: '1964',
      material: 'Yellow gold',
      diameter: 35,
      lugWidth: 18,
      acquired: '2025-01-19',
      condition: 'Very good',
      box: 'Original',
      papers: 'No',
      notes: 'Hand-wound movement. The original strap is in the box.',
    },
  ]) {
    const w = await (await page.request.post(url + '/api/watches', { data })).json()
    if (data.brand === 'Arden') {
      const photo = await page.request.post(url + '/api/watches/' + w.id + '/photos', {
        headers: { 'Content-Type': 'image/webp', 'If-Match': String(w.revision) },
        data: sample.buffer,
      })
      expect(photo.ok()).toBeTruthy()
    }
  }
  await page.goto(url + '/collection')
  await expect(page.locator('.card')).toHaveCount(4)
  await expect(page.locator('.brand')).toHaveCSS('font-family', /Georgia/)
  await expect(page.locator('.card strong').first()).toHaveCSS('font-family', /Georgia/)
  await expect(page.locator('.stamp').first()).toHaveCSS('font-family', /monospace/)
  await expect(page.locator('.stamp')).toHaveText(['1964 · Ref. A-42', '1938', 'Ref. 175/1'])
  const phone = info.project.name === 'phone'
  const columns = await page
    .locator('.card')
    .evaluateAll((cards) => new Set(cards.map((card) => card.getBoundingClientRect().left)).size)
  expect(columns).toBe(phone ? 1 : 4)
  const first = page.getByRole('link', { name: /^Arden Classique 1964 · Ref. A-42$/i })
  const cover = await first.locator('.photo').boundingBox()
  const model = await first.locator('strong').boundingBox()
  if (phone) expect(model!.x).toBeGreaterThan(cover!.x + cover!.width)
  else expect(model!.y).toBeGreaterThan(cover!.y + cover!.height)
  await page
    .locator('.card img')
    .evaluateAll((images: HTMLImageElement[]) => Promise.all(images.map((img) => img.decode())))
  await page.screenshot({ scale: 'css', path: info.outputPath('grid.png'), fullPage: true })
  await expect(page.locator('.card svg.placeholder')).toHaveCount(3)
  await expect(page.locator('.card img')).toHaveCount(1)
  await first.click()
  const stage = page.locator('.stage')
  await stage.locator('img').evaluate((img: HTMLImageElement) => img.decode())
  expect((await stage.boundingBox())!.x).toBeCloseTo(cover!.x)
  await page.screenshot({ scale: 'css', path: info.outputPath('watch.png'), fullPage: true })
  await page.goBack()
  await expect(first).toBeFocused()
  const card = page.locator('.card').filter({ hasText: 'Field GMT' })
  await expect(card).toHaveAccessibleName(/^Meridian Field GMT Ref. 175\/1$/i)
  const photoWidth = await card.locator('.photo').evaluate((photo) => photo.clientWidth)
  await page.keyboard.press('/')
  await page.getByRole('textbox').fill('175/1')
  await expect(page.locator('.card')).toHaveCount(1)
  await expect(card).toHaveAccessibleName(/^Meridian Field GMT Ref. 175\/1$/i)
  expect(await card.locator('.photo').evaluate((photo) => photo.clientWidth)).toBe(photoWidth)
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
  await expectNoHorizontalOverflow(page)
  await page
    .locator('.card')
    .filter({ hasText: 'M'.repeat(200) })
    .click()
  await expect(page.locator('.record .stamp')).toHaveText('Y'.repeat(200) + ' · Ref. ' + 'R'.repeat(200))
  await expectNoHorizontalOverflow(page)
  await page.getByText('Add watch', { exact: true }).click()
  await expect(page.getByLabel('Brand *')).toBeFocused()
  await expect(page.getByLabel('Brand *')).toHaveValue('')
  await expect(page.locator('.record')).toBeVisible()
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

test('empty sections open the same editor and save into the selected section', async ({
  page,
  url,
}, info) => {
  await page.goto(url)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const editor = page.getByRole('dialog', { name: 'Add watch' })
  for (const [section, title, action] of [
    ['Collection', 'Add your first watch', 'Add watch'],
    ['Wishlist', 'Save a watch for later', 'Add to wishlist'],
    ['Archive', 'Keep a record of watches you used to own', 'Add to archive'],
  ]) {
    await page.getByRole('link', { name: section + ' 0' }).click()
    await expect(page.getByRole('heading', { name: title })).toBeVisible()
    await expect(page.locator('main button')).toHaveCount(1)
    await expect(page.locator('main input, .card')).toHaveCount(0)
    await expect(button('Search watches')).toHaveCount(0)
    await expect(page.getByRole('combobox', { name: 'Sort watches' })).toHaveCount(0)
    await page.screenshot({
      scale: 'css',
      animations: 'disabled',
      path: info.outputPath(section + '.png'),
    })
    await page.keyboard.press('/')
    await expect(page.getByRole('textbox')).toHaveCount(0)
    await button(action).click()
    await expect(editor.getByLabel('Brand *')).toBeFocused()
    await editor.getByLabel('Brand *').fill('Example')
    await editor.getByLabel('Model *').fill(section)
    await button('Save watch').click()
    await expect(page.getByRole('link', { name: section + ' 1' })).toHaveAttribute(
      'aria-current',
      'location',
    )
    const picker = page.getByRole('combobox', { name: 'Move watch to' })
    await expect(picker.locator('option:checked')).toHaveText('Move to…')
    await expect(picker.locator('option[value="' + section.toLowerCase() + '"]')).toHaveCount(0)
    await page.getByRole('link', { name: 'Back to ' + section }).click()
    await expect(page.locator('.card')).toHaveCount(1)
    await expect(button('Add watch')).toBeVisible()
  }
  await page.reload()
  for (const section of ['Collection', 'Wishlist', 'Archive']) {
    await expect(page.getByRole('link', { name: section + ' 1' })).toBeVisible()
  }
})

test('cancelling the first watch confirms changes and leaves the section empty', async ({
  page,
  url,
}) => {
  await newWatch(page, url, 'Classique')
  const editor = page.getByRole('dialog', { name: 'Add watch' })
  const model = editor.getByLabel('Model *')
  await model.press('/')
  await expect(model).toHaveValue('Classique/')
  page.once('dialog', (d) => d.dismiss())
  await page.keyboard.press('Escape')
  await expect(model).toHaveValue('Classique/')
  await editor.getByLabel('Select photos').setInputFiles(sample)
  await editor.getByRole('button', { name: 'Remove example.webp' }).click()
  page.once('dialog', (d) => d.accept())
  await editor.getByRole('button', { name: 'Cancel' }).click()
  await expect(editor).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Add your first watch' })).toBeVisible()
  await page.getByRole('button', { name: 'Add watch' }).click()
  await expect(editor.getByLabel('Brand *')).toHaveValue('')
  await expect(model).toHaveValue('')
})

test('the first watch can safely retry a lost reply without creating a duplicate', async ({
  page,
  url,
}) => {
  await newWatch(page, url, 'Field GMT')
  const editor = page.getByRole('dialog', { name: 'Add watch' })
  await page.route(
    '**/api/watches',
    async (route) => {
      const reply = await route.fetch()
      expect(reply.status()).toBe(201)
      await route.abort()
    },
    { times: 1 },
  )
  const submit = editor.getByRole('button', { name: 'Save watch' })
  await submit.click()
  await expect(editor.getByRole('alert')).toContainText('Could not reach')
  await expect(editor.getByRole('alert')).toContainText('Retry in this form')
  await submit.click()
  await expect(page.getByRole('heading', { name: 'Field GMT' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Field GMT' })).toBeVisible()
  await page.getByRole('link', { name: 'Back to Collection' }).click()
  await expect(page.locator('.card')).toHaveCount(1)
})

test('the compact editor remembers custom choices across sections and stores exact euros', async ({
  page,
  url,
}, info) => {
  await newWatch(page, url)
  const editor = page.getByRole('dialog', { name: 'Add watch' })
  const field = (name: string) => editor.getByLabel(name)
  const option = (name: string) => page.getByRole('option', { name, exact: true })
  const save = editor.getByRole('button', { name: 'Save watch' })
  const specs = editor.getByText('Specifications', { exact: true })
  const ownership = editor.getByText('Purchase', { exact: true })
  const material = field('Case material')
  const brand = field('Brand *')
  const seller = field('Bought from')
  const price = field('Price paid')
  await expect(editor.locator('[name]')).toHaveCount(15)
  await expect(editor.locator('[required]')).toHaveCount(2)
  await expect(editor.locator('summary')).toHaveText([
    'Specifications',
    'Purchase',
    'Box and papers',
    'Notes',
  ])
  await expect(editor.getByRole('combobox', { name: 'Move watch to' })).toHaveCount(0)
  await editor.getByLabel('Production year').fill('c. 1988')
  await page.screenshot({ scale: 'css', path: info.outputPath('editor.png') })
  await specs.click()
  await material.click()
  await expect(option('Rose gold')).toBeVisible()
  await page.screenshot({ scale: 'css', path: info.outputPath('materials.png') })
  await material.fill('Tantalum')
  const addMaterial = option('+ Add “Tantalum”')
  if (info.project.name === 'phone') await addMaterial.tap()
  else await addMaterial.click()
  await expect(material).toHaveAttribute('aria-expanded', 'false')
  await expect(material).toHaveValue('Tantalum')
  await field('Case diameter (mm)').fill('30.5')
  await field('Lug width (mm)').fill('16')
  await ownership.click()
  await price.fill('9.500,29')
  await seller.fill('House  One')
  await seller.press('ArrowDown')
  await seller.press('Enter')
  await expect(seller).toHaveValue('House One')
  await field('Condition at purchase').selectOption('Like new')
  await editor.getByText('Box and papers', { exact: true }).click()
  await field('Papers').scrollIntoViewIfNeeded()
  await page.screenshot({ scale: 'css', path: info.outputPath('ownership.png') })
  await save.click()
  await expect(page.getByText('9.500,29 €')).toBeVisible()
  await expect(page.getByText('16 mm')).toBeVisible()
  await expect(page.getByText('Like new')).toBeVisible()
  await page.reload()
  const [stored] = await (await page.request.get(url + '/api/watches')).json()
  expect(stored).toMatchObject({
    priceCents: 950029,
    diameter: 30.5,
    lugWidth: 16,
    year: 'c. 1988',
    material: 'Tantalum',
  })
  expect(stored).not.toHaveProperty('price')
  await page.getByRole('button', { name: 'Search watches' }).click()
  await expect(page.getByRole('textbox')).toBeFocused()
  await page.getByRole('textbox').fill('tantalum')
  await expect(page.locator('.card')).toHaveCount(1)
  await page.getByRole('link', { name: 'Wishlist 0' }).click()
  await page.getByRole('button', { name: 'Add to wishlist' }).click()
  await brand.click()
  await option('Example').click()
  await expect(brand).toHaveValue('Example')
  await field('Model *').fill('Other')
  await specs.click()
  await material.fill('tant')
  await material.press('ArrowDown')
  await material.press('Enter')
  await expect(material).toHaveValue('Tantalum')
  await ownership.click()
  await seller.fill('house   one')
  await expect(option('House One')).toHaveCount(1)
  await expect(editor.getByRole('option', { name: /Add/ })).toHaveCount(0)
  await seller.press('Escape')
  await expect(seller).toHaveAttribute('aria-expanded', 'false')
  await save.click()
  await expect(page.getByText('House One')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Wishlist 1' })).toHaveAttribute(
    'aria-current',
    'location',
  )
})

test('a price can be corrected, set to zero, edited and cleared', async ({ page, url }) => {
  await newWatch(page, url)
  const price = page.getByLabel('Price paid')
  const ownership = page.locator('summary').filter({ hasText: 'Purchase' })
  const edit = page.getByRole('button', { name: 'Edit watch', exact: true })
  const update = page.getByRole('button', { name: 'Save changes' })
  await ownership.click()
  await price.fill('3,456')
  await ownership.click()
  await page.getByRole('button', { name: 'Save watch' }).click()
  await expect(price).toBeVisible()
  expect(await price.evaluate((el: HTMLInputElement) => el.validationMessage)).toContain('euro amount')
  expect(await (await page.request.get(url + '/api/watches')).json()).toEqual([])
  await price.fill('0')
  await page.getByRole('button', { name: 'Save watch' }).click()
  await expect(page.getByText('0,00 €')).toBeVisible()
  await edit.click()
  await ownership.click()
  await expect(price).toHaveValue('0,00')
  await price.fill('1234.5')
  await price.blur()
  await expect(price).toHaveValue('1.234,50')
  await update.click()
  await expect(page.getByText('1.234,50 €')).toBeVisible()
  await edit.click()
  await ownership.click()
  await price.clear()
  await update.click()
  await expect(edit).toBeVisible()
  const [watch] = await (await page.request.get(url + '/api/watches')).json()
  expect(watch.priceCents).toBeNull()
})

test('archiving requires a save, validates dates and clears the sale only after confirmation', async ({
  page,
  url,
}, info) => {
  const { id } = await (
    await page.request.post(url + '/api/watches', {
      data: {
        brand: 'Example',
        model: 'Automatic',
        seller: 'First shop',
        priceCents: 159029,
        acquired: '2021-06-10',
      },
    })
  ).json()
  const path = url + '/watches/' + id
  await page.goto(path)
  const section = page.getByRole('combobox', { name: 'Move watch to' })
  const sale = page.getByRole('dialog', { name: 'Move Automatic to Archive?' })
  const date = sale.getByLabel('Sale date')
  const archive = sale.getByRole('button', { name: 'Archive watch' })
  await section.selectOption('archive')
  await expect(page).toHaveURL(path + '/archive')
  await sale.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('link', { name: 'Collection 1' })).toHaveAttribute(
    'aria-current',
    'location',
  )
  await section.selectOption('archive')
  await date.fill('2020-06-10')
  await archive.click()
  await expect(sale.getByRole('alert')).toContainText('before purchase')
  page.once('dialog', (d) => d.dismiss())
  await page.goBack()
  await expect(page).toHaveURL(path + '/archive')
  await expect(date).toHaveValue('2020-06-10')
  page.once('dialog', (d) => d.accept())
  await page.keyboard.press('Escape')
  await expect(page.getByRole('link', { name: 'Collection 1' })).toHaveAttribute(
    'aria-current',
    'location',
  )
  const list = async () => (await page.request.get(url + '/api/watches')).json()
  expect((await list())[0]).toMatchObject({ revision: 1, status: 'collection', sold: '' })
  await section.selectOption('archive')
  await expect(date).toHaveValue('')
  await date.fill('2023-02-28')
  await sale.getByLabel('Sale price').fill('1.720,08')
  await sale.getByLabel('Sold via').fill('Watch fair')
  await page.screenshot({ path: info.outputPath('archive.png'), scale: 'css' })
  await archive.click()
  await expect(page).toHaveURL(path)
  await expect(page.getByRole('link', { name: 'Archive 1' })).toHaveAttribute('aria-current', 'location')
  await page.getByRole('link', { name: 'Home', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'No watches in Collection' })).toBeVisible()
  await expect(page.getByText('Cost of watches you own').locator('..')).toContainText('0,00 €')
  await expect(page.getByText('All purchases').locator('..')).toContainText('1.590,29 €')
  await expect(page.locator('.finances')).toContainText('−129,79 €')
  await expect(page.getByText('Gain on sales').locator('..')).toContainText('129,79 €')
  await expect(page.getByRole('slider', { name: 'Ownership period' })).toHaveAttribute(
    'aria-valuetext',
    '2023, 0 owned, 0 bought, 1 sold',
  )
  await page.goBack()
  await expect(page).toHaveURL(path)
  await page.reload()
  await expect(page.getByText('First shop')).toBeVisible()
  await expect(page.getByText('Watch fair')).toBeVisible()
  await expect(page.getByText('1.720,08 €')).toBeVisible()
  await page.getByRole('button', { name: 'Edit watch', exact: true }).click()
  await expect(page.getByLabel('Sale date')).toHaveValue('2023-02-28')
  await page.getByLabel('Sale price').fill('0')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByText('0,00 €')).toBeVisible()
  page.once('dialog', (d) => d.dismiss())
  await section.selectOption('collection')
  await expect(page.getByRole('link', { name: 'Archive 1' })).toHaveAttribute('aria-current', 'location')
  expect((await list())[0]).toMatchObject({
    revision: 3,
    salePriceCents: 0,
    sold: '2023-02-28',
    soldVia: 'Watch fair',
  })
  page.once('dialog', (d) => d.accept())
  await section.selectOption('collection')
  await expect(page.getByRole('link', { name: 'Collection 1' })).toHaveAttribute(
    'aria-current',
    'location',
  )
  await expect(page.getByText('Watch fair')).toHaveCount(0)
  expect((await list())[0]).toMatchObject({
    revision: 4,
    salePriceCents: null,
    sold: '',
    soldVia: '',
    seller: 'First shop',
    priceCents: 159029,
  })
})

test('direct Archive entry and a conflicting sale edit keep the newer sale', async ({ page, url }) => {
  await page.goto(url + '/archive/new')
  await page.getByLabel('Brand *').fill('Example')
  await page.getByLabel('Model *').fill('Field')
  await page.getByLabel('Sale date').fill('2024-02-12')
  await page.getByLabel('Sale price').fill('0,29')
  await page.getByLabel('Sold via').fill('Auction')
  await page.getByRole('button', { name: 'Save watch' }).click()
  await expect(page.getByText('0,29 €')).toBeVisible()
  const [stored] = await (await page.request.get(url + '/api/watches')).json()
  expect(stored).toMatchObject({
    status: 'archive',
    sold: '2024-02-12',
    salePriceCents: 29,
    soldVia: 'Auction',
    seller: '',
  })
  await page.getByRole('button', { name: 'Edit watch', exact: true }).click()
  await page.getByLabel('Sale price').clear()
  const update = await page.request.put(url + '/api/watches/' + stored.id, {
    data: { ...stored, salePriceCents: 201 },
  })
  expect(update.ok()).toBe(true)
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('alert')).toContainText('changed elsewhere')
  page.once('dialog', (d) => d.accept())
  await page.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('link', { name: /Example Field/ }).click()
  await expect(page.getByText('2,01 €')).toBeVisible()
})

test('Home shows only owned history and finances, with interactive periods and private prices', async ({
  page,
  url,
}, info) => {
  await page.clock.setFixedTime(new Date('2026-10-12T12:00:00Z'))
  const add = async (data: object) => {
    const response = await page.request.post(url + '/api/watches', {
      data: { brand: 'Example', model: 'Field', ...data },
    })
    expect(response.ok()).toBe(true)
    return response.json()
  }
  await add({ status: 'wishlist', model: 'Wish', priceCents: 987654321, acquired: '2010-03-24' })
  await page.goto(url)
  await expect(page).toHaveTitle('Home · Safe')
  await expect(page.getByRole('heading', { name: 'Add your first watch' })).toBeVisible()
  await page.getByRole('button', { name: 'Add watch' }).click()
  await expect(page).toHaveURL(url + '/collection/new')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page).toHaveURL(url + '/')

  const current = await add({
    brand: 'Arden',
    model: 'Classique',
    year: '1964',
    diameter: 34.5,
    material: 'Yellow gold',
    lugWidth: 18,
    condition: 'Excellent',
    priceCents: 180029,
    reference: 'A-42',
    acquired: '2026-09-17',
  })
  const photo = await page.request.post(url + '/api/watches/' + current.id + '/photos', {
    headers: { 'Content-Type': 'image/webp', 'If-Match': '1' },
    data: sample.buffer,
  })
  expect(photo.ok()).toBe(true)
  const past = await add({
    status: 'archive',
    brand: 'North',
    model: 'Sector',
    year: '1938',
    diameter: 32,
    priceCents: 77500,
    acquired: '2020-05-04',
    sold: '2024-06-05',
    salePriceCents: 62501,
  })
  await add({
    brand: 'Meridian',
    model: 'GMT',
    year: '1998',
    diameter: 38,
    material: 'Stainless steel',
    lugWidth: 20,
    condition: 'Very good',
    priceCents: 95000,
    acquired: '2021-08-16',
  })
  await add({
    brand: 'Meridian',
    model: 'Pilot',
    year: '2005',
    diameter: 39,
    material: 'Stainless steel',
    lugWidth: 20,
    condition: 'Good',
    priceCents: 0,
    acquired: '2022-01-21',
  })
  await add({
    brand: 'North',
    model: 'Diver',
    year: '1977',
    diameter: 41,
    material: 'Stainless steel',
    lugWidth: 22,
    condition: 'Very good',
    priceCents: 220000,
    acquired: '2022-10-28',
  })
  await add({
    brand: 'Arden',
    model: 'Chronograph',
    year: '1980',
    diameter: 37,
    material: 'White gold',
    lugWidth: 19,
    condition: 'Excellent',
    priceCents: 385050,
    acquired: '2023-02-14',
  })
  await add({
    status: 'archive',
    brand: 'Arden',
    model: 'Moon',
    priceCents: 35100,
    acquired: '2023-05-11',
    sold: '2024-09-11',
    salePriceCents: 36000,
  })
  await add({
    year: '2020',
    material: 'Titanium',
    condition: 'Unworn',
    priceCents: 130000,
    acquired: '2025-03-16',
  })
  await add({
    brand: 'Lumière',
    model: 'Régulateur',
    year: '1980s',
    diameter: 35.5,
    material: 'Yellow gold',
    lugWidth: 18,
    condition: 'Excellent',
    priceCents: 112500,
    acquired: '2019-03-17',
  })
  const photos: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('/api/photos/')) photos.push(req.url())
  })
  await page.reload()
  const main = page.getByRole('main')
  await expect(main.getByRole('heading', { name: '7 watches from 5 brands' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Home', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  )
  const watches = main.getByRole('region', { name: 'Collection history' })
  const thumbnail = watches.locator('img')
  await expect(thumbnail).toHaveCount(1)
  await thumbnail.evaluate((img: HTMLImageElement) => img.decode())
  expect(photos).toHaveLength(1)
  expect(photos[0]).toMatch(/\?size=thumb$/)
  await expect(watches.getByRole('heading', { name: 'Latest purchase' })).toBeVisible()
  await expect(watches.getByRole('link')).toHaveAccessibleName(
    /^Arden Classique 1964 · Ref. A-42 Bought 17 Sep 2026$/i,
  )
  await expect(watches.locator('.balance')).toHaveText('7 watches as of 12 Oct 2026')
  const metrics = main.locator('.metrics')
  const age = metrics.getByRole('button', { name: /Average age/ })
  const diameter = metrics.getByRole('button', { name: /Average case diameter/ })
  await expect(age).toContainText('≈ 36.1 years')
  await age.click()
  await expect(main.locator('#basis')).toHaveText(
    'Age is measured from the year each watch was made. The watch from the 1980s counts as 1985.',
  )
  await diameter.click()
  await expect(diameter).toContainText('37.5 mm')
  await expect(main.locator('#basis')).toContainText('6 of 7 watches')
  await diameter.click()
  await expect(main.locator('#basis')).toBeHidden()
  await expect(watches).not.toContainText('€')
  const finances = main.getByRole('region', { name: 'Finances', exact: true })
  await expect(finances.getByText('Cost of watches you own').locator('..')).toContainText('11.225,79 €')
  await expect(finances.getByText('All purchases').locator('..')).toContainText('12.351,79 €')
  await expect(finances).toContainText('985,01 €')
  await expect(finances).toContainText('11.366,78 €')
  await expect(finances.getByText('Loss on sales').locator('..')).toContainText('140,99 €')
  await expect(finances.locator('.cashline')).toHaveText('2026 · 1.800,29 € in purchases')
  await expect(main).not.toContainText('Wish')
  const range = main.getByLabel('Chart range')
  const line = watches.getByRole('slider', { name: 'Ownership period' })
  const cash = finances.getByRole('slider', { name: 'Cash flow period' })
  await expect(range.getByRole('option')).toHaveCount(9)
  await expect(line).toHaveAttribute('aria-valuetext', '2026, 7 owned, 1 bought, 0 sold')
  await page.mouse.move(0, 0)
  await page.screenshot({
    path: info.outputPath('home.png'),
    scale: 'css',
    fullPage: true,
    animations: 'disabled',
  })
  const position = { x: 10, y: 30 }
  if (info.project.name === 'phone') await line.tap({ position })
  else await line.click({ position })
  await expect(line).toHaveAttribute('aria-valuetext', '2019, 1 owned, 1 bought, 0 sold')
  await line.press('End')
  await line.press('ArrowLeft')
  await line.press('ArrowLeft')
  await expect(line).toHaveAttribute('aria-valuetext', '2024, 5 owned, 0 bought, 2 sold')
  await expect(cash).toHaveAttribute('aria-valuetext', /2024, purchases 0,00 €, sales 985,01 €/)
  await expect(watches.getByRole('heading', { name: '2 watches sold' })).toBeVisible()
  await expect(watches.locator('.balance')).toHaveText('5 watches at the end of 2024')
  await expect(watches.locator('.activity strong')).toHaveText(['Moon', 'Sector'])
  await expect(finances.locator('.cashline')).toHaveText('2024 · 985,01 € in sales')
  await range.selectOption('2024')
  await expect(line).toHaveAttribute('aria-valuetext', 'Sep 2024, 5 owned, 0 bought, 1 sold')
  await cash.press('ArrowLeft')
  await main.getByRole('button', { name: 'Previous period' }).click()
  await line.press('ArrowLeft')
  await expect(line).toHaveAttribute('aria-valuetext', 'Jun 2024, 6 owned, 0 bought, 1 sold')
  await expect(main.locator('.activity')).toContainText('Sold 5 Jun 2024')
  await expect(finances.locator('.cashline')).toHaveText('Jun 2024 · 625,01 € in sales')
  await main.getByRole('button', { name: 'Hide prices' }).click()
  await expect(finances).toHaveCount(0)
  await expect(watches).toBeVisible()
  await expect(metrics).toContainText('37.5 mm')
  await expect(main).not.toContainText(/€|paid|cost|cash|finance|price[s]? known|proceeds|gain/i)
  await expect(cash).toHaveCount(0)
  const link = main.getByRole('link', { name: /North Sector/i })
  await link.click()
  await expect(page).toHaveURL(url + '/watches/' + past.id)
  await expect(main).not.toContainText(/€|Price paid|Sale price/)
  await expect(main.getByText('5 Jun 2024')).toBeVisible()
  await main.getByRole('button', { name: 'Show prices' }).click()
  await expect(main.getByText('625,01 €')).toBeVisible()
  await expect(main.getByText('775,00 €')).toBeVisible()
  await main.getByRole('button', { name: 'Hide prices' }).click()
  await page.getByRole('link', { name: 'Back to Home' }).click()
  await expect(range).toHaveValue('2024')
  await expect(main.getByRole('button', { name: 'Show prices' })).toBeVisible()
  await expect(link).toBeFocused()
  await page.reload()
  await expect(main.getByRole('button', { name: 'Show prices' })).toBeVisible()
  await main.getByRole('button', { name: 'Show prices' }).click()
  await expect(finances).toBeVisible()
  await page.getByRole('link', { name: 'Collection 7' }).click()
  await expect(page.locator('.card')).toHaveCount(7)
  await expect(page.locator('.card img')).toHaveCount(1)
  await page.goBack()
  await expect(page).toHaveURL(url + '/')
  await expect(finances).toBeVisible()
})

test('the ownership line and period selection follow elapsed days at New Year', async ({
  page,
  url,
}, info) => {
  await page.clock.setFixedTime(new Date('2027-01-02T12:00:00Z'))
  for (const acquired of ['2024-06-01', '2026-09-10']) {
    await page.request.post(url + '/api/watches', {
      data: { brand: 'Example', model: 'Field', priceCents: 500, acquired },
    })
  }
  await page.goto(url)
  const line = page.getByRole('slider', { name: 'Ownership period' })
  const cash = page.getByRole('slider', { name: 'Cash flow period' })
  await expect(page.locator('.metrics')).toContainText('Average case diameter—')
  await expect(page.locator('.finances')).toContainText('10,00 €')
  await expect(page.locator('.finances')).not.toContainText(/All purchases|Net spend|on sales/)
  await expect(page.locator('.finances')).toContainText('No sales recorded.')
  await page.getByRole('button', { name: /Average case diameter/ }).click()
  await expect(page.getByText('No case diameters recorded.')).toBeVisible()
  const box = (await line.boundingBox())!
  await line.press('Home')
  const position = { x: box.width * 0.9, y: 40 }
  if (info.project.name === 'phone') await line.tap({ position })
  else await line.click({ position })
  await expect(line).toHaveAttribute('aria-valuetext', /2026, 2 owned/)
  const marker = (await line.locator('.marker').boundingBox())!
  expect((marker.x + marker.width / 2 - box.x) / box.width).toBeCloseTo(1096 / 1098, 3)

  // Only two days of 2027 are visible. Its label remains a usable target.
  const tick = line.getByText('2027')
  if (info.project.name === 'phone') await tick.tap()
  else await tick.click()
  await expect(line).toHaveAttribute('aria-valuetext', '2027, 2 owned, 0 bought, 0 sold')
  await expect(cash).toHaveAttribute('aria-valuetext', /2027, purchases/)
  await expect(page.getByRole('heading', { name: 'No purchases or sales yet' })).toBeVisible()
  await expect(page.locator('.balance')).toHaveText('2 watches as of 2 Jan 2027')
  const selection = (await line.locator('.selection').boundingBox())!
  expect(selection.width / box.width).toBeCloseTo(2 / 1098, 3)
  const barSelection = (await cash.locator('.selection').boundingBox())!
  expect(barSelection.width / (await cash.boundingBox())!.width).toBeCloseTo(1 / 4, 3)
  await page.setViewportSize({ width: 320, height: 680 })
  await expect(line.locator('.tick.active')).toHaveText('2027')
  await expectNoHorizontalOverflow(page)
  await line.press('ArrowLeft')
  await expect(line).toHaveAttribute('aria-valuetext', /2026, 2 owned/)
  await expectNoHorizontalOverflow(page)
})

test('incomplete history never fabricates ownership, including an archive-only catalogue', async ({
  page,
  url,
}, info) => {
  const create = (details: object) =>
    page.request.post(url + '/api/watches', { data: { brand: 'A', model: 'M', ...details } })
  await create({ status: 'archive', sold: '2024-05-22', salePriceCents: 0 })
  await create({ status: 'archive', priceCents: 129 })
  await page.goto(url + '/index.html')
  await expect(page).toHaveURL(url + '/')
  await expect(page.getByRole('heading', { name: 'No watches in Collection' })).toBeVisible()
  await expect(page.getByText(/Add purchase dates to see/)).toBeVisible()
  await expect(page.getByRole('slider', { name: 'Ownership period' })).toHaveCount(0)
  await expect(page.getByRole('slider', { name: 'Cash flow period' })).toHaveAttribute(
    'aria-valuetext',
    /sales 0,00 €/,
  )
  await expect(page.locator('.finances')).toContainText('Requires both purchase and sale prices.')
  await create({ acquired: '2021-05-23', year: 'c. 1950', priceCents: Number.MAX_SAFE_INTEGER })
  await create({ year: '1980' })
  await page.reload()
  await expect(page.locator('.history')).toContainText('1 of 4 watches')
  await page.getByRole('button', { name: /Average age/ }).click()
  await expect(page.locator('#basis')).toContainText('1 of 2 watches')
  await page.setViewportSize({ width: 320, height: 680 })
  await page.screenshot({ path: info.outputPath('partial.png'), scale: 'css', fullPage: true })
  await expectNoHorizontalOverflow(page)
})

test('mixed activity distinguishes missing sale prices from a free purchase and links both events', async ({
  page,
  url,
}, info) => {
  await page.clock.setFixedTime(new Date('2027-01-02T12:00:00Z'))
  const sold = await (
    await page.request.post(url + '/api/watches', {
      data: {
        brand: 'A',
        model: 'Sector',
        status: 'archive',
        acquired: '2026-03-19',
        sold: '2026-12-10',
        priceCents: 500,
      },
    })
  ).json()
  await page.request.post(url + '/api/watches', {
    data: {
      brand: 'B',
      model: 'Diver',
      year: '1930s',
      acquired: '2026-10-10',
      priceCents: 0,
    },
  })
  await page.goto(url)
  const history = page.getByRole('region', { name: 'Collection history' })
  const finances = page.getByRole('region', { name: 'Finances' })
  await expect(page.getByRole('heading', { name: '1 watch from 1 brand' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Average age/ })).toContainText('≈ 92 years')
  await expect(history.getByRole('heading', { name: '2 purchases and 1 sale' })).toBeVisible()
  await expect(history.locator('.balance')).toHaveText('1 watch at the end of 2026')
  await expect(history.locator('time')).toHaveText(['10 Dec 2026', '10 Oct 2026', '19 Mar 2026'])
  await expect(finances.locator('.collection-cost dd')).toHaveText('0,00 €')
  await expect(finances.locator('.net dd')).toHaveText('—')
  await expect(finances.locator('.cashline')).toHaveText(
    '2026 · 5,00 € in purchases · Sale price unknown',
  )
  await page.screenshot({ path: info.outputPath('mixed.png'), scale: 'css', fullPage: true })
  const bought = history.getByRole('link', { name: /Sector Bought/i })
  await bought.click()
  await expect(page).toHaveURL(url + '/watches/' + sold.id)
  await page.goBack()
  await expect(bought).toBeFocused()
  await history.getByLabel('Chart range').selectOption('2026')
  await expect(finances.locator('.cashline')).toHaveText('Dec 2026 · Sale price unknown')
  await history.getByRole('slider').press('ArrowLeft')
  await expect(history.getByRole('heading', { name: 'No purchases or sales' })).toBeVisible()
  await history.getByRole('slider').press('ArrowLeft')
  await expect(finances.locator('.cashline')).toHaveText('Oct 2026 · 0,00 € in purchases')
  await expect(history.getByRole('heading', { name: 'Latest purchase' })).toBeVisible()
  await history.getByRole('slider').press('Home')
  await history.getByRole('slider').press('ArrowRight')
  await history.getByRole('slider').press('ArrowRight')
  await expect(history.getByRole('heading', { name: '1 watch added' })).toBeVisible()
  await expectNoHorizontalOverflow(page)
})

test('a busy year keeps every watch reachable and restores the selected row', async ({
  page,
  url,
}, info) => {
  await page.clock.setFixedTime(new Date('2027-01-02T12:00:00Z'))
  const materials = ['Stainless steel', 'Yellow gold', 'White gold', 'Silver', 'Titanium', 'Rose gold']
  for (let i = 0; i < 18; i++) {
    await page.request.post(url + '/api/watches', {
      data: {
        brand: 'Brand ' + (i % 12),
        model: i === 17 ? 'A'.repeat(200) : 'Model ' + i,
        acquired:
          2024 + Math.floor(i / 6) + '-' + ['01', '03', '03', '06', '07', '09'][i % 6] + '-' + (i + 10),
        priceCents: 20000 + i * i * 1700,
        diameter: 26.5 + (i % 12),
        material: materials[i % 6],
        year: i % 3 ? String(1952 + i * 4) : '1930s',
      },
    })
  }
  await page.goto(url)
  await expect(page.getByRole('heading', { name: '18 watches from 12 brands' })).toBeVisible()
  const activity = page.getByRole('region', { name: '6 watches added' })
  const rows = activity.getByRole('link')
  await expect(rows).toHaveCount(6)
  await expect(rows.first()).toHaveAccessibleName(new RegExp('A'.repeat(200)))
  await expect(rows.nth(1)).toBeInViewport()
  await expect(page.locator('.finances')).not.toContainText('All purchases')
  await expectNoHorizontalOverflow(page)
  await page.screenshot({ path: info.outputPath('busy.png'), scale: 'css', fullPage: true })
  await rows.last().click()
  await expect(page.getByRole('heading', { name: 'Model 12' })).toBeVisible()
  await page.getByRole('link', { name: 'Back to Home' }).click()
  await expect(rows.last()).toBeFocused()
  await expect(rows.last()).toBeInViewport()
  await page.setViewportSize({ width: 320, height: 680 })
  await expectNoHorizontalOverflow(page)
  await page.getByLabel('Chart range').selectOption('2026')
  await expect(page.locator('.period output')).toHaveText('Sep 2026')
  const brands = page.getByRole('region', { name: 'Brands', exact: true })
  const dialog = page.getByRole('dialog')
  await brands.getByRole('button', { name: 'All 12' }).click()
  await expect(dialog.getByRole('link')).toHaveCount(18)
  await dialog.getByRole('button', { name: 'Close' }).click()
  await page.getByRole('button', { name: /Other materials/ }).click()
  await expect(dialog.getByRole('link')).toHaveCount(6)
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expectNoHorizontalOverflow(page)
})

test('Home opens the watches behind each chart, keeps the month in sync and hides all price groups', async ({
  page,
  url,
}, info) => {
  await page.clock.setFixedTime(new Date('2027-01-02T12:00:00Z'))
  const add = async (data: object) => {
    const response = await page.request.post(url + '/api/watches', {
      data: { brand: 'Arden', model: 'Classique', ...data },
    })
    expect(response.ok()).toBe(true)
  }
  await add({
    year: '1950s',
    acquired: '2025-01-01',
    diameter: 32,
    material: 'Yellow gold',
    lugWidth: 18,
    priceCents: 0,
    box: 'Original',
  })
  await add({
    model: 'Pilot',
    year: '1958',
    acquired: '2026-03-12',
    diameter: 33.5,
    material: 'Yellow gold',
    lugWidth: 18,
    priceCents: 90000,
    papers: 'No',
  })
  await add({
    brand: 'North',
    model: 'GMT',
    year: '1970',
    acquired: '2026-04-04',
    diameter: 37,
    material: 'Stainless steel',
    priceCents: 150000,
    condition: 'Excellent',
  })
  await add({ brand: 'North', model: 'Undated' })
  await add({
    status: 'archive',
    year: '1950',
    acquired: '2024-12-01',
    sold: '2026-03-04',
    priceCents: 110000,
    salePriceCents: 150050,
    model: 'Former',
  })
  await add({ status: 'wishlist', model: 'Wish', year: '1950', priceCents: 75000 })
  await page.goto(url)
  const main = page.getByRole('main')
  const region = (name: string) => main.getByRole('region', { name, exact: true })
  const profile = region('Collection breakdown')
  const dialog = page.getByRole('dialog')
  await expect(page.locator('.metrics')).toContainText('1 Dec 2024')
  await expect(page.locator('.metrics')).toContainText('2 watches')
  await expect(profile.getByRole('region')).toHaveCount(8)
  await expect(region('Lug width')).toContainText('2 of 4')
  await expect(region('Case material')).toContainText('3 of 4')
  await expect(region('Brands').getByRole('button', { name: /Arden/ })).toContainText('50%')
  await expect(region('Finances').getByText('Average price paid').locator('..')).toContainText(
    '800,00 €',
  )
  await expect(region('Finances').getByText('Median price paid').locator('..')).toContainText('900,00 €')
  const month = main.getByRole('button', { name: 'Mar 2026 · 1 purchase · 1 sale' })
  await month.click()
  await expect(month).toHaveAttribute('aria-pressed', 'true')
  await expect(main.getByLabel('Chart range')).toHaveValue('2026')
  await expect(page.locator('.period output')).toHaveText('Mar 2026')
  await expect(page.locator('.cashline')).toHaveText(
    'Mar 2026 · 900,00 € in purchases · 1.500,50 € in sales',
  )
  await expect(page.locator('.activity strong')).toHaveText(['Pilot', 'Former'])
  const decade = region('Production decade').getByRole('button', { name: '1950s · 2 watches' })
  await decade.click()
  await expect(dialog.getByRole('link')).toHaveCount(2)
  await expect(dialog).not.toContainText(/Former|Wish|€/i)
  await page.screenshot({ path: info.outputPath('group.png'), scale: 'css' })
  await dialog.getByRole('link', { name: /Pilot/ }).click()
  await expect(page.getByRole('heading', { name: 'Pilot' })).toBeVisible()
  await page.getByRole('link', { name: 'Back to Home' }).click()
  await expect(decade).toBeFocused()
  await expect(page.locator('.period output')).toHaveText('Mar 2026')
  await region('Cost by brand').getByRole('button', { name: /Arden/ }).click()
  await expect(dialog).toContainText('0,00 €')
  await expect(dialog.getByRole('link', { name: /Pilot/ })).toContainText('900,00 €')
  await dialog.getByRole('button', { name: 'Close' }).click()
  await region('Purchase prices')
    .getByRole('button', { name: /Under €500/ })
    .click()
  await expect(dialog.getByRole('link')).toHaveCount(1)
  await expect(dialog.getByRole('link')).toContainText('Classique')
  await page.keyboard.press('Escape')
  await main.getByRole('button', { name: 'Hide prices' }).click()
  await expect(main).not.toContainText(/€|paid|cost|cash|finance|median|purchase prices/i)
  await region('Case material')
    .getByRole('button', { name: /Yellow gold/ })
    .click()
  await expect(dialog.getByRole('link')).toHaveCount(2)
  await expect(dialog).not.toContainText('€')
  await dialog.getByRole('button', { name: 'Close' }).click()
  await region('Case diameter')
    .getByRole('button', { name: /32 mm to under 34 mm/ })
    .click()
  await expect(dialog.getByRole('link')).toHaveCount(2)
  await dialog.getByRole('button', { name: 'Close' }).click()
  await page.setViewportSize({ width: 320, height: 680 })
  await expectNoHorizontalOverflow(page)
})
