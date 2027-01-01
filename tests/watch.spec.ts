import { test as base, expect } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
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
const sample = resolve('public/first-watch.webp')

test('save photos, change the cover, edit, move through all sections and delete', async ({
  page,
  url,
}, info) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url)
  await expect(page.getByRole('heading', { name: 'Your first watch' })).toBeVisible()
  await page.screenshot({ scale: 'css', path: info.outputPath('empty.png') })
  await button('Add watch').click()
  await page.getByLabel('Brand *').fill('Élan')
  await page.getByLabel('Model *').fill('Série 1')
  await page.getByLabel('Reference').fill('ABC-123')
  await page.getByLabel('Select photos').setInputFiles([
    { name: 'example.webp', mimeType: 'image/webp', buffer: await sharp(sample).webp().toBuffer() },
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
  await button('Close').click()
  await page.reload()
  const card = page.locator('.card')
  await expect(card).toContainText('Série 2')
  await expect(page.locator('body')).not.toContainText('PRIVATE-42')
  const [stored] = await (await page.request.get(url + '/api/watches')).json()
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
  await expect(page.getByText('Your first watch', { exact: true })).toBeVisible()
  expect(await (await page.request.get(url + '/api/watches')).json()).toEqual([])
  expect(errors).toEqual([])
})

test('photo failure keeps the record and stale changes cannot overwrite newer edits', async ({
  page,
  url,
}) => {
  await page.goto(url)
  await page.getByText('Add your first watch').click()
  await page.getByLabel('Brand *').fill('Example')
  await page.getByLabel('Model *').fill('Automatic')
  await page
    .getByLabel('Select photos')
    .setInputFiles({ name: 'invalid.jpeg', mimeType: 'image/jpeg', buffer: Buffer.from('bad') })
  await page.getByText('Save watch').click()
  await expect(page.getByRole('alert')).toContainText('Watch saved')
  await page.getByLabel('Select photos').setInputFiles(sample)
  await expect(page.getByText('Cover', { exact: true })).toBeVisible()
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

test('photographs and placeholder dials, long names and narrow screens', async ({ page, url }, info) => {
  for (const [brand, model, reference] of [
    ['Lumière', 'Régulateur', 'R 39'],
    ['Meridian', 'Field GMT', '175/1'],
    ['North', 'A very long model name that needs several lines to display', '1929'],
    ['Arden', 'Classique', 'A-42'],
  ]) {
    const w = await (
      await page.request.post(url + '/api/watches', {
        data: { brand, model, reference, status: 'collection' },
      })
    ).json()
    if (brand === 'Arden') {
      const photo = await page.request.post(url + '/api/watches/' + w.id + '/photos', {
        headers: { 'Content-Type': 'image/webp', 'If-Match': String(w.revision) },
        data: await sharp(sample).webp().toBuffer(),
      })
      expect(photo.ok()).toBeTruthy()
    }
  }
  await page.goto(url)
  await expect(page.locator('.card')).toHaveCount(4)
  await page.locator('.card img').evaluate((img: HTMLImageElement) => img.decode())
  await page.screenshot({ scale: 'css', path: info.outputPath('grid.png'), fullPage: true })
  await expect(page.locator('.placeholder')).toHaveCount(3)
  await page.setViewportSize({ width: 320, height: 680 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await page.getByText('Add watch', { exact: true }).click()
  await expect(page.getByLabel('Brand *')).toBeFocused()
  expect(await page.locator('dialog').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
})

test('a lost create reply followed by a newer edit and retry leaves one updated watch', async ({
  page,
  url,
}) => {
  await page.goto(url)
  await page.getByText('Add your first watch').click()
  await page.getByLabel('Brand *').fill('Example')
  await page.getByLabel('Model *').fill('First')
  await page.route(
    '**/api/watches',
    async (route) => {
      const reply = await route.fetch()
      expect(reply.status()).toBe(201)
      await route.abort()
    },
    { times: 1 },
  )
  await page.getByText('Save watch').click()
  await expect(page.getByRole('alert')).toContainText('Could not reach')
  const [watch] = await (await page.request.get(url + '/api/watches')).json()
  const changed = await page.request.put(url + '/api/watches/' + watch.id, {
    data: { ...watch, model: 'Updated' },
  })
  expect(changed.ok()).toBeTruthy()
  await page.getByText('Save watch').click()
  await expect(page.getByRole('alert')).toContainText('already succeeded')
  page.once('dialog', (d) => d.accept())
  await page.getByText('Cancel').click()
  await expect(page.locator('.card')).toHaveCount(1)
  await expect(page.locator('.card')).toContainText('Updated')
})
