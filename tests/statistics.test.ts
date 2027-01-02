import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blankWatch, type Watch } from '../shared/model.ts'
import { euroAmount } from '../shared/price.ts'
import { overview, timeline } from '../src/statistics.ts'

const today = '2026-03-16'
function watch(input: Partial<Watch>): Watch {
  return {
    ...blankWatch(),
    brand: 'A',
    model: 'B',
    id: '1',
    revision: 1,
    photos: [],
    createdAt: '2020-04-04T20:50:00Z',
    updatedAt: '2023-08-25T02:25:00Z',
    ...input,
  }
}

test('current age and cost exclude past watches, lifetime flows include them and ignore wishes', () => {
  const stats = overview(
    [
      watch({ year: '1980', acquired: '2023-07-07', priceCents: 10000 }),
      watch({ year: ' 2025 ', brand: 'a', priceCents: 0 }),
      watch({ year: '1980s', brand: 'B' }),
      watch({ year: '2027' }),
      watch({ year: '' }),
      watch({ status: 'wishlist', year: '1950', priceCents: 111111, acquired: '2010-02-25' }),
      watch({ status: 'archive', year: '1960', priceCents: 11300, salePriceCents: 11001 }),
      watch({ status: 'archive', priceCents: 99, salePriceCents: 100 }),
      watch({ status: 'archive', priceCents: null, salePriceCents: 1000 }),
      watch({ status: 'archive', priceCents: 0, salePriceCents: null }),
    ],
    today,
  )
  assert.equal(stats.count, 5)
  assert.equal(stats.brands, 2)
  assert.equal(stats.years, 2)
  assert.equal(stats.age, 23.5)
  assert.deepEqual(stats.retained, { cents: 10000n, known: 2, count: 5 })
  assert.deepEqual(stats.paid, { cents: 21399n, known: 5, count: 9 })
  assert.deepEqual(stats.proceeds, { cents: 12101n, known: 3, count: 4 })
  assert.deepEqual(stats.realized, { cents: -298n, known: 2, count: 4 })
  assert.equal(stats.net, 9298n)
  assert.equal(stats.events.length, 1)
  assert.equal(stats.undated, 12)
})

test('unknown amounts stay distinct from zero and an empty category', () => {
  const missing = overview([watch({ status: 'archive', priceCents: 80 })], today)
  assert.equal(missing.proceeds.cents, null)
  assert.equal(missing.realized.cents, null)
  assert.equal(missing.net, null)
  assert.equal(missing.age, null)
  assert.deepEqual(missing.events, [])
  const gift = overview([watch({ priceCents: 0 })], today)
  assert.equal(gift.net, 0n)
  assert.equal(gift.proceeds.cents, 0n)
  const sold = overview([watch({ status: 'archive', priceCents: 0, salePriceCents: 19 })], today)
  assert.equal(sold.net, -19n)
  assert.equal(sold.realized.cents, 19n)
  assert.equal(euroAmount(sold.net!), '−0,19')
  const large = overview(
    [watch({ priceCents: Number.MAX_SAFE_INTEGER }), watch({ priceCents: 2 })],
    today,
  )
  assert.equal(euroAmount(large.net!), '90.071.992.547.409,93')
})

test('annual and monthly history use calendar dates, carry opening balances and group same-day trades', () => {
  const stats = overview(
    [
      watch({ acquired: '2024-12-31', priceCents: 400 }),
      watch({
        status: 'archive',
        acquired: '2022-04-10',
        sold: '2024-02-29',
        priceCents: 80,
        salePriceCents: 29,
      }),
      watch({
        status: 'archive',
        acquired: '2024-02-29',
        sold: '2024-02-29',
        priceCents: 10,
        salePriceCents: 20,
      }),
      watch({
        status: 'archive',
        acquired: '2022-01-01',
        sold: '2026-03-16',
        priceCents: 700,
        salePriceCents: 0,
      }),
    ],
    today,
  )
  const all = timeline(stats.events, today, null)
  assert.equal(all.opening, 0)
  assert.deepEqual(
    all.periods.map((p) => [p.label, p.owned, p.paid.count, p.proceeds.count]),
    [
      ['2022', 2, 2, 0],
      ['2023', 2, 0, 0],
      ['2024', 2, 2, 2],
      ['2025', 2, 0, 0],
      ['2026', 1, 0, 1],
    ],
  )
  assert.deepEqual(
    all.steps.map((s) => s.owned),
    [1, 2, 1, 2, 1],
  )
  const year = timeline(stats.events, today, 2024)
  assert.equal(year.opening, 2)
  assert.equal(year.periods.length, 12)
  assert.equal(year.periods[1].name, 'Feb 2024')
  assert.equal(year.periods[1].paid.cents, 10n)
  assert.equal(year.periods[1].proceeds.cents, 49n)
  assert.deepEqual(year.steps, [
    { x: 1 + 28 / 29, owned: 1 },
    { x: 11 + 30 / 31, owned: 2 },
  ])
  const current = timeline(stats.events, today, 2026)
  assert.equal(current.periods.length, 3)
  assert.equal(current.opening, 2)
  assert.equal(current.periods.at(-1)?.owned, 1)
})

test('one-sided dates can contribute to trends without inventing ownership or using save dates', () => {
  const stats = overview(
    [
      watch({ status: 'archive', sold: '2021-08-01', salePriceCents: 123 }),
      watch({ status: 'archive', acquired: '2022-07-31', priceCents: 10 }),
      watch({ acquired: '2027-01-01' }),
      watch({ priceCents: 123 }),
      watch({ acquired: '2025-01-02' }),
    ],
    today,
  )
  assert.equal(stats.count, 3)
  assert.equal(stats.trackedCount, 1)
  assert.equal(stats.undated, 4)
  const all = timeline(stats.events, today, null)
  assert.equal(all.firstYear, 2021)
  assert.deepEqual(
    all.periods.map((p) => p.owned),
    [0, 0, 0, 0, 1, 1],
  )
  assert.equal(all.periods[0].proceeds.cents, 123n)
  assert.equal(all.periods[1].paid.cents, 10n)
  assert.equal(all.periods[4].paid.cents, null)
  assert.equal(all.steps.length, 1)
})
