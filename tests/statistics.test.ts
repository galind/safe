import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blankWatch, type Watch } from '../shared/model.ts'
import { euroAmount } from '../shared/price.ts'
import { overview, timeline } from '../src/statistics.ts'
import { collectionBreakdown, purchaseBreakdown } from '../src/breakdowns.ts'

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
  assert.equal(stats.years, 3)
  assert.equal(stats.decades, 1)
  assert.equal(stats.age, (46 + 1 + 41) / 3)
  assert.deepEqual(stats.retained, { cents: 10000n, known: 2, count: 5 })
  assert.deepEqual(stats.paid, { cents: 21399n, known: 5, count: 9 })
  assert.deepEqual(stats.proceeds, { cents: 12101n, known: 3, count: 4 })
  assert.deepEqual(stats.realized, { cents: -298n, known: 2, count: 4 })
  assert.equal(stats.net, 9298n)
  assert.equal(stats.events.length, 1)
  assert.equal(stats.undated, 12)
})

test('average diameter only uses recorded measurements from the current collection', () => {
  const watches = [
    watch({ diameter: null }),
    watch({ status: 'archive', diameter: 42 }),
    watch({ status: 'wishlist', diameter: 29 }),
  ]
  const missing = overview(watches, today)
  assert.equal(missing.diameter, null)
  assert.equal(missing.measured, 0)
  const stats = overview([...watches, watch({ diameter: 30.5 }), watch({ diameter: 37 })], today)
  assert.equal(stats.diameter, 33.75)
  assert.equal(stats.measured, 2)
})

test('purchase milestones use dated purchases over the last twelve months, including archived watches', () => {
  const stats = overview(
    [
      watch({ status: 'wishlist', acquired: '2019-10-10' }),
      watch({ acquired: '2025-03-16' }),
      watch({ acquired: '2025-03-17' }),
      watch({ status: 'archive', acquired: '2025-10-20', sold: '2025-10-21' }),
      watch({ acquired: today }),
      watch({ acquired: '2026-03-17' }),
      watch({}),
    ],
    today,
  )
  assert.equal(stats.firstPurchase, '2025-03-16')
  assert.equal(stats.recentPurchases, 3)
})

test('breakdowns group only current records, normalize names and preserve gaps and exact measurements', () => {
  const stats = overview(
    [
      watch({
        brand: 'A  & B',
        year: '1930s',
        material: 'Yellow gold',
        diameter: 25.9,
        lugWidth: 17.5,
        box: 'No',
      }),
      watch({
        brand: 'a & b',
        year: '1959',
        material: 'yellow  Gold',
        diameter: 28,
        lugWidth: 17.5,
        papers: 'Original',
      }),
      watch({ brand: 'C', year: '1950', diameter: 29.99, condition: 'Excellent' }),
      watch({ brand: 'D', year: 'c. 1950', diameter: 44 }),
      watch({ brand: 'D', year: '2030' }),
      watch({ status: 'archive', year: '1960', diameter: 30, material: 'Silver' }),
      watch({ status: 'wishlist', year: '1920', diameter: 20, lugWidth: 20 }),
    ],
    today,
  )
  const data = collectionBreakdown(stats.current, 2026)
  const counts = (groups: { label: string; watches: Watch[] }[]) =>
    groups.map((group) => [group.label, group.watches.length])
  assert.deepEqual(counts(data.brands), [
    ['A & B', 2],
    ['D', 2],
    ['C', 1],
  ])
  assert.deepEqual(counts(data.materials), [['Yellow gold', 2]])
  assert.deepEqual(counts(data.widths), [['17.5 mm', 2]])
  assert.deepEqual(counts(data.decades), [
    ['1930s', 1],
    ['1940s', 0],
    ['1950s', 2],
  ])
  assert.deepEqual(counts(data.diameters.filter((group) => group.watches.length)), [
    ['Under 26 mm', 1],
    ['28 mm to under 30 mm', 2],
    ['44 mm and up', 1],
  ])
  assert.deepEqual(counts(data.conditions), [['Excellent', 1]])
  assert.deepEqual(counts(data.boxes), [['No', 1]])
  assert.deepEqual(counts(data.papers), [['Original', 1]])
  assert.deepEqual(collectionBreakdown([watch({})], 2026).diameters, [])
})

test('price distributions keep gifts, omit unknowns and round means and medians to the nearest cent', () => {
  const stats = overview(
    [
      watch({ brand: 'A', priceCents: 0 }),
      watch({ brand: 'a', priceCents: 50000 }),
      watch({ brand: 'B', priceCents: 49999 }),
      watch({ brand: 'B', priceCents: 2000000 }),
      watch({ brand: 'C' }),
      watch({ status: 'archive', priceCents: 1 }),
      watch({ status: 'wishlist', priceCents: 99 }),
    ],
    today,
  )
  const data = purchaseBreakdown(stats.current)
  assert.deepEqual(
    data.brands.map(({ label, cents }) => [label, cents]),
    [
      ['B', 2049999n],
      ['A', 50000n],
    ],
  )
  assert.equal(data.average, 525000n)
  assert.equal(data.median, 50000n)
  assert.deepEqual(
    data.prices.map((bin) => bin.watches.length),
    [2, 1, 0, 0, 0, 0, 0, 1],
  )
  const unknown = purchaseBreakdown([watch({})])
  assert.deepEqual(unknown, { average: null, median: null, prices: [], brands: [] })
  const max = Number.MAX_SAFE_INTEGER
  const large = purchaseBreakdown([max, max - 1, max].map((priceCents) => watch({ priceCents })))
  assert.equal(large.average, BigInt(max))
  assert.equal(large.median, BigInt(max))
  assert.equal(large.brands[0].cents, 3n * BigInt(max) - 1n)
})

test('average age uses the middle year of a decade without changing the saved year', () => {
  const vintage = watch({ year: '1930s' })
  assert.equal(overview([vintage], today).age, 2026 - 1935)
  assert.equal(vintage.year, '1930s')
  const stats = overview(
    ['1930', ' 1930S ', "1930's", '1930’s', '1931s', '1930–1939', 'c. 1930', '2030s'].map((year) =>
      watch({ year }),
    ),
    today,
  )
  assert.equal(stats.years, 4)
  assert.equal(stats.decades, 3)
  assert.equal(stats.age, (96 + 3 * 91) / 4)
})

test('a decade enters the average when its midpoint is no longer in the future', () => {
  const watches = [watch({ year: '2020s' })]
  assert.equal(overview(watches, '2024-12-31').age, null)
  assert.equal(overview(watches, '2025-01-01').age, 0)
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
    { x: 59 / 366, owned: 1 },
    { x: 365 / 366, owned: 2 },
  ])
  const current = timeline(stats.events, today, 2026)
  assert.equal(current.periods.length, 3)
  assert.equal(current.opening, 2)
  assert.equal(current.periods.at(-1)?.owned, 1)
  assert.equal(current.periods[2].start, 59 / 75)
  assert.deepEqual(current.steps, [{ x: 74 / 75, owned: 1 }])
})

test('the current year only spans the days through today, including days with no activity', () => {
  const day = '2025-01-02'
  const { events } = overview(
    [watch({ acquired: '2024-01-01' }), watch({ acquired: '2025-01-01' })],
    day,
  )
  const all = timeline(events, day, null)
  assert.deepEqual(
    all.periods.map((p) => [p.start, p.end]),
    [
      [0, 366 / 368],
      [366 / 368, 1],
    ],
  )
  assert.deepEqual(all.steps, [
    { x: 0, owned: 1 },
    { x: 366 / 368, owned: 2 },
  ])
  const firstDay = timeline(events, '2025-01-01', 2025)
  assert.equal(firstDay.periods[0].start, 0)
  assert.equal(firstDay.periods[0].end, 1)
  assert.deepEqual(firstDay.steps, [{ x: 0, owned: 2 }])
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
