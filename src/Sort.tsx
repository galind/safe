import { useMemo, useState } from 'react'
import { ArrowUpDown } from 'lucide-react'
import type { Section, Watch } from '../shared/model.ts'

const dateFields = { collection: 'acquired', wishlist: 'createdAt', archive: 'sold' } as const

function options(section: Section) {
  const [recent, earliest] = {
    collection: ['Recently purchased', 'Earliest purchases first'],
    wishlist: ['Recently added', 'Earliest additions first'],
    archive: ['Recently sold', 'Earliest sales first'],
  }[section]
  return {
    'date-desc': recent,
    'date-asc': earliest,
    'brand-asc': 'Brand A–Z',
    'brand-desc': 'Brand Z–A',
    'year-asc': 'Production year · Oldest first',
    'year-desc': 'Production year · Newest first',
  }
}

type Order = keyof ReturnType<typeof options>
const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })

// Use the first year in a range, an approximate date or a decade such as "1930s".
function productionYear(text: string) {
  return text.match(/(?:^|\D)([1-9]\d{3})(?!\d)/)?.[1] ?? ''
}

function sortedSection(watches: Watch[], section: Section, order: Order) {
  const list = watches.filter((w) => w.status === section)
  const direction = order.endsWith('-asc') ? 1 : -1
  if (order.startsWith('brand')) {
    return list.sort(
      (a, b) => direction * collator.compare(a.brand, b.brand) || collator.compare(a.model, b.model),
    )
  }
  const key = order.startsWith('year')
    ? (w: Watch) => productionYear(w.year)
    : (w: Watch) => w[dateFields[section]]
  return list.sort((a, b) => {
    const left = key(a)
    const right = key(b)
    // Unknown dates stay at the end in both directions. Ties keep the catalogue's insertion order.
    if (!left || !right) return Number(!left) - Number(!right)
    return direction * left.localeCompare(right)
  })
}

function savedOrder(section: Section): Order {
  try {
    const saved = localStorage.getItem('safe.sort.' + section)
    if (saved && Object.hasOwn(options(section), saved)) return saved as Order
  } catch {
    // The browser may block site storage.
  }
  return 'date-desc'
}

export function useSectionSort(watches: Watch[], section: Section) {
  const [orders, setOrders] = useState(() => ({
    collection: savedOrder('collection'),
    wishlist: savedOrder('wishlist'),
    archive: savedOrder('archive'),
  }))
  const order = orders[section]
  const inSection = useMemo(() => sortedSection(watches, section, order), [watches, section, order])
  function choose(next: Order) {
    setOrders((current) => ({ ...current, [section]: next }))
    try {
      localStorage.setItem('safe.sort.' + section, next)
    } catch {
      // The selection still works for the rest of this visit.
    }
  }
  return { inSection, order, choose }
}

export function SortPicker({
  section,
  order,
  choose,
}: {
  section: Section
  order: Order
  choose: (next: Order) => void
}) {
  const choices = options(section)
  return (
    <label
      className="sort"
      data-custom={order !== 'date-desc' || undefined}
      title={'Sort by ' + choices[order]}
    >
      <ArrowUpDown aria-hidden="true" />
      <span aria-hidden="true">{choices[order]}</span>
      <select aria-label="Sort watches" value={order} onChange={(e) => choose(e.target.value as Order)}>
        {Object.entries(choices).map(([value, label]) => (
          <option value={value} key={value}>
            {label}
          </option>
        ))}
      </select>
    </label>
  )
}
