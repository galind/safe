import type { Watch } from '../shared/model.ts'
import { choiceKey } from '../shared/choices.ts'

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

export function overview(watches: Watch[], today: string) {
  const owned = watches.filter((w) => w.status !== 'wishlist')
  const current = owned.filter((w) => w.status === 'collection')
  const archive = owned.filter((w) => w.status === 'archive')
  const year = Number(today.slice(0, 4))
  const ages = current
    .map((w) => w.year.trim())
    .filter((y) => /^[1-9]\d{3}$/.test(y) && Number(y) <= year)
    .map((y) => year - Number(y))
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

  return {
    count: current.length,
    brands: new Set(current.map((w) => choiceKey(w.brand))).size,
    age: ages.length ? ages.reduce((a, b) => a + b, 0) / ages.length : null,
    years: ages.length,
    retained: total(current.map((w) => w.priceCents)),
    paid,
    proceeds,
    realized,
    net: paid.cents === null || proceeds.cents === null ? null : paid.cents - proceeds.cents,
    events,
    trackedCount,
    undated: owned.length + archive.length - events.length,
  }
}

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const dayMs = 86400000

// All years are grouped by year. Selecting a year gives month-by-month detail.
// Each bucket has equal space, with the final bucket ending today.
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
  const end =
    year === null || year === thisYear
      ? Date.parse(today) + dayMs
      : Date.parse(String(year + 1).padStart(4, '0') + '-01-01')
  const periods = bins.map(({ label, name, start, events }, i) => {
    const duration = (bins[i + 1]?.start ?? end) - start
    const purchases = events.filter((e) => e.kind === 'purchase')
    const sales = events.filter((e) => e.kind === 'sale')
    // Resolve each day together so same-day trades have no invented intraday peak.
    for (const [j, event] of events.entries()) {
      if (event.tracked) owned += event.kind === 'purchase' ? 1 : -1
      if (events[j + 1]?.day !== event.day && owned !== (steps.at(-1)?.owned ?? opening)) {
        steps.push({ x: i + (Date.parse(event.day) - start) / duration, owned })
      }
    }
    return {
      name,
      label,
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
