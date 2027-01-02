import type { Watch } from '../shared/model.ts'
import { choiceKey } from '../shared/choices.ts'
import { months } from './date.ts'

// Each saved amount fits a safe integer. A lifetime sum need not.
function total(amounts: (number | null)[]) {
  let known = 0
  let sum = 0n
  for (const amount of amounts) {
    if (amount === null) continue
    known++
    sum += BigInt(amount)
  }
  return { cents: known || !amounts.length ? sum : null, known, count: amounts.length }
}

export type Total = ReturnType<typeof total>
type Transaction = {
  watch: Watch
  day: string
  kind: 'purchase' | 'sale'
  tracked: boolean
}

function recorded(day: string, today: string) {
  if (!/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(day) || day > today) return false
  const time = Date.parse(day)
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === day
}

export function productionYear(value: string, currentYear: number) {
  const text = value.trim()
  const decade = /^[1-9]\d{2}0['’]?s$/i.test(text)
  if (!decade && !/^[1-9]\d{3}$/.test(text)) return null
  const year = decade ? Number(text.slice(0, 4)) + 5 : Number(text)
  return year > currentYear ? null : { year, decade }
}

function averageAge(watches: Watch[], currentYear: number) {
  let totalAge = 0
  let years = 0
  let decades = 0
  let estimatedYear: number | null = null
  for (const watch of watches) {
    const date = productionYear(watch.year, currentYear)
    if (!date) continue
    const { year, decade } = date
    totalAge += currentYear - year
    years++
    if (decade) {
      decades++
      estimatedYear = decades === 1 ? year : null
    }
  }
  return { age: years ? totalAge / years : null, years, decades, estimatedYear }
}

export function overview(watches: Watch[], today: string) {
  const owned = watches.filter((w) => w.status !== 'wishlist')
  const current = owned.filter((w) => w.status === 'collection')
  const archive = owned.filter((w) => w.status === 'archive')
  const diameters = current.map((w) => w.diameter).filter((mm) => mm !== null)
  const paid = total(owned.map((w) => w.priceCents))
  const proceeds = total(archive.map((w) => w.salePriceCents))
  const realized = total(
    archive.map((w) =>
      w.priceCents === null || w.salePriceCents === null ? null : w.salePriceCents - w.priceCents,
    ),
  )

  const events: Transaction[] = []
  let trackedCount = 0
  for (const watch of owned) {
    const { acquired, sold, status } = watch
    const purchase = recorded(acquired, today)
    const sale = status === 'archive' && recorded(sold, today) && (!purchase || sold >= acquired)
    // An unpaired archive date is useful for cash flow, but would create a
    // phantom holding or a negative balance if used in the ownership line.
    const tracked = purchase && (status === 'collection' || sale)
    if (tracked) trackedCount++
    if (purchase) events.push({ watch, day: acquired, kind: 'purchase', tracked })
    if (sale) events.push({ watch, day: sold, kind: 'sale', tracked })
  }
  events.sort((a, b) => a.day.localeCompare(b.day))

  const purchases = events.filter((event) => event.kind === 'purchase')
  const thisYear = Number(today.slice(0, 4))
  const lastYear = String(thisYear - 1).padStart(4, '0') + today.slice(4)
  return {
    current,
    count: current.length,
    brands: new Set(current.map((w) => choiceKey(w.brand))).size,
    ...averageAge(current, thisYear),
    diameter: diameters.length ? diameters.reduce((sum, mm) => sum + mm, 0) / diameters.length : null,
    measured: diameters.length,
    retained: total(current.map((w) => w.priceCents)),
    paid,
    proceeds,
    realized,
    net: paid.cents === null || proceeds.cents === null ? null : paid.cents - proceeds.cents,
    events,
    firstPurchase: purchases[0]?.day,
    recentPurchases: purchases.filter((event) => event.day > lastYear).length,
    trackedCount,
    undated: owned.length + archive.length - events.length,
  }
}

const dayMs = 86400000

// Group by year or, within a single year, by month.
export function timeline(events: Transaction[], today: string, year: number | null) {
  const thisYear = Number(today.slice(0, 4))
  const firstYear = Number(events[0]?.day.slice(0, 4) ?? thisYear)
  const length =
    year === null ? thisYear - firstYear + 1 : year === thisYear ? Number(today.slice(5, 7)) : 12
  const bins = Array.from({ length }, (_, i) => {
    const prefix =
      year === null
        ? String(firstYear + i).padStart(4, '0')
        : String(year).padStart(4, '0') + '-' + String(i + 1).padStart(2, '0')
    const start = Date.parse(prefix + (year === null ? '-01-01' : '-01'))
    return {
      start,
      label: year === null ? prefix : months[i],
      name: year === null ? prefix : months[i] + ' ' + year,
      events: [] as Transaction[],
    }
  })
  let owned = 0
  for (const event of events) {
    const y = Number(event.day.slice(0, 4))
    if (year !== null && y < year) {
      if (event.tracked) owned += event.kind === 'purchase' ? 1 : -1
    } else if (year === null || y === year) {
      const index = year === null ? y - firstYear : Number(event.day.slice(5, 7)) - 1
      bins[index].events.push(event)
    }
  }
  const opening = owned
  const steps: { x: number; owned: number }[] = []
  // Use the same fraction of elapsed calendar days for steps and period boundaries.
  // The exclusive end includes today, even on January 1.
  const origin = bins[0].start
  const end =
    year === null || year === thisYear
      ? Date.parse(today) + dayMs
      : Date.parse(String(year + 1).padStart(4, '0') + '-01-01')
  const position = (date: number) => (date - origin) / (end - origin)
  const periods = bins.map(({ label, name, start, events }, i) => {
    const purchases = events.filter((e) => e.kind === 'purchase')
    const sales = events.filter((e) => e.kind === 'sale')
    // Resolve each day together so same-day trades have no invented intraday peak.
    for (const [j, event] of events.entries()) {
      if (event.tracked) owned += event.kind === 'purchase' ? 1 : -1
      if (events[j + 1]?.day !== event.day && owned !== (steps.at(-1)?.owned ?? opening)) {
        steps.push({ x: position(Date.parse(event.day)), owned })
      }
    }
    return {
      name,
      label,
      start: position(start),
      end: position(bins[i + 1]?.start ?? end),
      events,
      owned,
      paid: total(purchases.map((e) => e.watch.priceCents)),
      proceeds: total(sales.map((e) => e.watch.salePriceCents)),
    }
  })
  return { firstYear, opening, periods, steps }
}

export type Timeline = ReturnType<typeof timeline>
export type Period = Timeline['periods'][number]
