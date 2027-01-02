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
  await page.getByRole('button', { name: 'Add watch' }).click()
  await page.getByLabel('Brand *').fill('Example')
  await page.getByLabel('Model *').fill(model)
}

test('Back and Forward restore sections, the search and the selected drawer', async ({ page, url }) => {
  for (const model of ['Field GMT', 'Automatic']) {
    await page.request.post(url + '/api/watches', {
      data: { brand: 'Example', model, status: 'wishlist' },
    })
  }
  await page.goto(url)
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
  await expect(page.getByRole('heading', { name: 'Start your collection' })).toBeVisible()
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
  await page.getByRole('combobox', { name: 'Section' }).selectOption('archive')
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
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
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
  await page.goto(url)
  await expect(page.getByRole('heading', { name: 'Start your collection' })).toBeVisible()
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
  await page.getByLabel('Diameter (mm)').fill('39.5')
  await page.getByText('Ownership', { exact: true }).click()
  await page.getByLabel('Purchase price').fill('1850')
  await page.getByLabel('Serial number').fill('PRIVATE-42')
  await page.getByRole('combobox', { name: 'Box', exact: true }).selectOption('Original')
  await page.getByLabel('Purchase date').fill('2025-01-19')
  await page.locator('summary').filter({ hasText: 'Notes' }).click()
  await page.locator('textarea[name=notes]').fill('Family watch')
  await button('Save watch').click()
  await expect(button('Photo 2')).toBeVisible()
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
  await expect(page.getByText('Start your collection', { exact: true })).toBeVisible()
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
  await expect(page.getByRole('button', { name: 'Add photos' })).toBeDisabled()
  await page.getByRole('link', { name: 'Back to Collection' }).click()
  await expect(page.locator('.card')).toContainText('Updated')
  await expect(page.locator('.placeholder')).toHaveCount(1)
})

test('photographs and watch icons, long names and narrow screens', async ({ page, url }, info) => {
  for (const [brand, model, reference, year] of [
    ['Lumière', 'Régulateur', '', ''],
    ['Meridian', 'Field GMT', '175/1', ''],
    ['North', 'Sector', '', '1938'],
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
  await expect(page.locator('.stamp')).toHaveText(['1964 · Ref. A-42', '1938', 'Ref. 175/1'])
  const phone = info.project.name === 'phone'
  const columns = await page
    .locator('.card')
    .evaluateAll((cards) => new Set(cards.map((card) => card.getBoundingClientRect().left)).size)
  expect(columns).toBe(phone ? 1 : 4)
  const first = page.getByRole('link', { name: /Watch 1 .*Classique/ })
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
  const card = page.locator('.card').filter({ hasText: 'Field GMT' })
  await expect(card.locator('.plate')).toHaveText('03')
  const photoWidth = await card.locator('.photo').evaluate((photo) => photo.clientWidth)
  await page.keyboard.press('/')
  await page.getByRole('textbox').fill('175/1')
  await expect(page.locator('.card')).toHaveCount(1)
  await expect(card.locator('.plate')).toHaveText('03')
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

test('empty sections open the same editor and save into the selected section', async ({
  page,
  url,
}, info) => {
  await page.goto(url)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const editor = page.getByRole('dialog', { name: 'Add watch' })
  for (const [section, title, action] of [
    ['Collection', 'Start your collection', 'Add watch'],
    ['Wishlist', 'Your wishlist is empty', 'Add to wishlist'],
    ['Archive', 'Your archive is empty', 'Add to archive'],
  ]) {
    await page.getByRole('link', { name: section + ' 0' }).click()
    await expect(page.getByRole('heading', { name: title })).toBeVisible()
    await expect(page.locator('main button')).toHaveCount(1)
    await expect(page.locator('main input, .plate')).toHaveCount(0)
    await expect(button('Search watches')).toHaveCount(0)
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
    await expect(page.getByRole('combobox', { name: 'Section' })).toHaveValue(section.toLowerCase())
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
  await expect(page.getByRole('heading', { name: 'Start your collection' })).toBeVisible()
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
  const ownership = editor.getByText('Ownership', { exact: true })
  const material = field('Case material')
  const brand = field('Brand *')
  const seller = field('Seller')
  const price = field('Purchase price')
  await expect(editor.locator('[name]')).toHaveCount(15)
  await expect(editor.locator('[required]')).toHaveCount(2)
  await expect(editor.locator('summary')).toHaveText(['Specifications', 'Ownership', 'Notes'])
  await expect(editor.getByRole('combobox', { name: 'Section' })).toHaveCount(0)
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
  await field('Diameter (mm)').fill('30.5')
  await field('Lug width (mm)').fill('16')
  await ownership.click()
  await price.fill('9.500,29')
  await seller.fill('House  One')
  await seller.press('ArrowDown')
  await seller.press('Enter')
  await expect(seller).toHaveValue('House One')
  await field('Condition at purchase').selectOption('Like new')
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
  const price = page.getByLabel('Purchase price')
  const ownership = page.locator('summary').filter({ hasText: 'Ownership' })
  const edit = page.getByRole('button', { name: 'Edit', exact: true })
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
