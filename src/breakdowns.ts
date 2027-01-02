import { choiceKey, cleanChoice } from '../shared/choices.ts'
import type { Watch } from '../shared/model.ts'
import { productionYear } from './statistics.ts'

export type Group = {
  label: string
  watches: Watch[]
  cents?: bigint
}

function ranked(groups: Group[]) {
  return groups.sort((a, b) => b.watches.length - a.watches.length || a.label.localeCompare(b.label))
}

function categories(watches: Watch[], field: 'brand' | 'material' | 'condition' | 'box' | 'papers') {
  const groups = Map.groupBy(watches, (watch) => choiceKey(watch[field]))
  groups.delete('')
  return ranked(
    Array.from(groups.values(), (watches) => ({ label: cleanChoice(watches[0][field]), watches })),
  )
}

function decades(watches: Watch[], currentYear: number) {
  const groups = Map.groupBy(watches, (watch) => {
    const date = productionYear(watch.year, currentYear)
    return date ? Math.floor(date.year / 10) * 10 : null
  })
  const years = [...groups.keys()].filter((year) => year !== null).sort((a, b) => a - b)
  if (!years.length) return []
  // Leave gaps so adjacent columns always represent adjacent decades.
  return Array.from({ length: 1 + (years.at(-1)! - years[0]) / 10 }, (_, i) => {
    const year = years[0] + i * 10
    return { label: year + 's', watches: groups.get(year) ?? [] }
  })
}

// The tick marks name the boundaries between columns. Each cutoff belongs to
// the column on its right. Keep interior gaps but omit empty tails.
function bands(
  watches: Watch[],
  field: 'diameter' | 'priceCents',
  cutoffs: number[],
  format: (value: number) => string,
) {
  const groups = Map.groupBy(watches, (watch) => {
    const value = watch[field]
    return value === null ? null : cutoffs.findLastIndex((n) => value >= n) + 1
  })
  const bins = Array.from({ length: cutoffs.length + 1 }, (_, i) => {
    const left = i ? format(cutoffs[i - 1]) : ''
    const right = i < cutoffs.length ? format(cutoffs[i]) : ''
    const label = !left ? 'Under ' + right : !right ? left + ' and up' : left + ' to under ' + right
    return { label, left, right, watches: groups.get(i) ?? [] }
  })
  const first = bins.findIndex((bin) => bin.watches.length)
  return first === -1 ? [] : bins.slice(first, bins.findLastIndex((bin) => bin.watches.length) + 1)
}

export function collectionBreakdown(current: Watch[], currentYear: number) {
  const widths = Map.groupBy(current, (watch) => watch.lugWidth)
  widths.delete(null)
  return {
    brands: categories(current, 'brand'),
    materials: categories(current, 'material'),
    decades: decades(current, currentYear),
    diameters: bands(current, 'diameter', [26, 28, 30, 32, 34, 36, 38, 40, 42, 44], (n) => n + ' mm'),
    widths: ranked(Array.from(widths, ([width, watches]) => ({ label: width + ' mm', watches }))),
    conditions: categories(current, 'condition'),
    boxes: categories(current, 'box'),
    papers: categories(current, 'papers'),
  }
}

function sum(watches: Watch[]) {
  return watches.reduce((total, watch) => total + BigInt(watch.priceCents!), 0n)
}

// Prices are nonnegative. Round half cents up, without losing precision on large totals.
function mean(watches: Watch[]) {
  const count = BigInt(watches.length)
  return count ? (sum(watches) + count / 2n) / count : null
}

export function purchaseBreakdown(current: Watch[]) {
  const priced = current
    .filter((watch) => watch.priceCents !== null)
    .sort((a, b) => a.priceCents! - b.priceCents!)
  const middle = Math.floor(priced.length / 2)
  const brands = categories(priced, 'brand')
    .map((group) => ({ ...group, cents: sum(group.watches) }))
    .sort((a, b) => Number(b.cents - a.cents))
  return {
    brands,
    average: mean(priced),
    median: mean(priced.slice(priced.length % 2 ? middle : middle - 1, middle + 1)),
    prices: bands(
      priced,
      'priceCents',
      [500, 1000, 2000, 3000, 5000, 10000, 20000].map((n) => n * 100),
      (n) => '€' + n / 100,
    ),
  }
}
