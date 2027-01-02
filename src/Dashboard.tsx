import { useMemo, useState, type ReactNode } from 'react'
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Info } from 'lucide-react'
import type { Watch } from '../shared/model.ts'
import { euroAmount } from '../shared/price.ts'
import type { useNavigation } from './navigation.ts'
import { displayDate, today } from './date.ts'
import { overview, timeline, type Period, type Total } from './statistics.ts'
import { Chart } from './Chart.tsx'
import { Portrait } from './Photos.tsx'
import { WatchLabel } from './Record.tsx'
import './dashboard.css'

export type Selection = { year: number | null; period?: string }
type Link = ReturnType<typeof useNavigation>['link']
type Stats = ReturnType<typeof overview>

function plural(n: number, noun: string) {
  return n + ' ' + noun + (n === 1 ? '' : noun === 'watch' ? 'es' : 's')
}

function money(cents: bigint | null) {
  return cents === null ? '—' : euroAmount(cents) + ' €'
}

function coverage({ known, count }: Total) {
  return known < count ? (
    <small>{count === 1 ? 'Price unknown' : known + ' of ' + count + ' prices recorded'}</small>
  ) : null
}

function WatchSummary({ stats, priceToggle }: { stats: Stats; priceToggle: ReactNode }) {
  const { count, brands, age, years, decades, estimatedYear, diameter, measured } = stats
  const [basis, setBasis] = useState<'age' | 'diameter'>()
  const roundedAge = age === null ? null : Number(age.toFixed(1))
  const ageBasis = !years
    ? 'Add a production year or decade to see the average age.'
    : years < count
      ? 'Based on ' + years + ' of ' + count + ' watches.'
      : 'Age is measured from the year each watch was made.'
  const estimate = estimatedYear
    ? ' The watch from the ' + (estimatedYear - 5) + 's counts as ' + estimatedYear + '.'
    : decades
      ? ' For ' + decades + ' watches dated by decade, the estimate uses the middle year.'
      : ''
  const diameterBasis = !measured
    ? 'No case diameters recorded.'
    : measured < count
      ? 'Based on ' + measured + ' of ' + count + ' watches.'
      : 'Every watch in Collection has a recorded case diameter.'
  return (
    <div className="lead">
      <div className="dash-heading">
        <h1>
          {count
            ? plural(count, 'watch') + ' from ' + plural(brands, 'brand')
            : 'No watches in Collection'}
        </h1>
        {priceToggle}
      </div>
      {count > 0 && (
        <>
          <div className="metrics">
            <button
              aria-controls="basis"
              aria-expanded={basis === 'age'}
              onClick={() => setBasis(basis === 'age' ? undefined : 'age')}
            >
              Average age
              <b>{roundedAge === null ? '—' : (decades ? '≈ ' : '') + plural(roundedAge, 'year')}</b>
              <Info />
            </button>
            <button
              aria-controls="basis"
              aria-expanded={basis === 'diameter'}
              onClick={() => setBasis(basis === 'diameter' ? undefined : 'diameter')}
            >
              Average case diameter
              <b>{diameter === null ? '—' : Number(diameter.toFixed(1)) + ' mm'}</b>
              <Info />
            </button>
          </div>
          <p id="basis" className="annotation" hidden={!basis}>
            {basis === 'age' ? ageBasis + estimate : diameterBasis}
          </p>
        </>
      )}
    </div>
  )
}

function FinanceSummary({ stats }: { stats: Stats }) {
  const { retained, paid, proceeds, realized, net } = stats
  const result = realized.cents
  const loss = result !== null && result < 0n
  return (
    <div className="finances">
      <dl aria-label="Lifetime finances">
        <div className="collection-cost">
          <dt>Cost of watches you own</dt>
          <dd>
            {money(retained.cents)}
            {coverage(retained)}
          </dd>
        </div>
        {proceeds.count > 0 && (
          <>
            <div>
              <dt>All purchases{coverage(paid)}</dt>
              <dd>{money(paid.cents)}</dd>
            </div>
            <div>
              <dt>
                Sale proceeds
                {proceeds.count === 1 && !proceeds.known ? (
                  <small>Sale price unknown</small>
                ) : (
                  coverage(proceeds)
                )}
              </dt>
              <dd>{money(proceeds.cents)}</dd>
            </div>
            <div className="net">
              <dt>Net spend</dt>
              <dd>{money(net)}</dd>
            </div>
            <div>
              <dt>
                {loss ? 'Loss on sales' : result ? 'Gain on sales' : 'Result on sales'}
                {realized.known < realized.count && (
                  <small>
                    {realized.known
                      ? 'Based on ' + realized.known + ' of ' + realized.count + ' sales.'
                      : 'Requires both purchase and sale prices.'}
                  </small>
                )}
              </dt>
              <dd>{money(loss ? -result : result)}</dd>
            </div>
          </>
        )}
      </dl>
      {!proceeds.count && <p className="annotation">No sales recorded.</p>}
      {(paid.known < paid.count || proceeds.known < proceeds.count) && (
        <p className="annotation">
          Totals include recorded prices only. A dash means the amount is unknown.
        </p>
      )}
    </div>
  )
}

function activityTitle(period: Period, stats: Stats, current: boolean) {
  const bought = period.paid.count
  const sold = period.proceeds.count
  if (bought && sold) return plural(bought, 'purchase') + ' and ' + plural(sold, 'sale')
  if (sold) return plural(sold, 'watch') + ' sold'
  if (bought === 1 && period.events[0] === stats.events.findLast((e) => e.kind === 'purchase'))
    return 'Latest purchase'
  if (bought) return plural(bought, 'watch') + ' added'
  return current ? 'No purchases or sales yet' : 'No purchases or sales'
}

function Activity({
  period,
  stats,
  asOf,
  link,
}: {
  period: Period
  stats: Stats
  asOf?: string
  link: Link
}) {
  return (
    <section className="activity" aria-labelledby="activity-title">
      <h3 id="activity-title">{activityTitle(period, stats, !!asOf)}</h3>
      {period.events.length > 0 && (
        <ul key={period.name}>
          {period.events.toReversed().map(({ watch, kind, day }) => (
            <li key={watch.id + kind}>
              <a {...link('/watches/' + watch.id)} id={kind + '-' + watch.id}>
                <span className="photo">
                  <Portrait watch={watch} thumbnail />
                </span>
                <div>
                  <WatchLabel watch={watch} />
                  <span className="when">
                    {kind === 'purchase' ? 'Bought' : 'Sold'}{' '}
                    <time dateTime={day}>{displayDate(day)}</time>
                  </span>
                </div>
                <ChevronRight />
              </a>
            </li>
          ))}
        </ul>
      )}
      {stats.trackedCount > 0 && (
        <p className="balance" aria-live="polite">
          <b>{plural(period.owned, 'watch')}</b>{' '}
          {asOf ? 'as of ' + displayDate(asOf) : 'at the end of ' + period.name}
        </p>
      )}
    </section>
  )
}

function cashSummary(period: Period) {
  const { paid, proceeds } = period
  if (!period.events.length) return 'No purchases or sales'
  return [
    paid.count && (paid.known ? money(paid.cents) + ' in purchases' : 'Purchase price unknown'),
    proceeds.count && (proceeds.known ? money(proceeds.cents) + ' in sales' : 'Sale price unknown'),
  ]
    .filter(Boolean)
    .join(' · ')
}

type DashboardProps = {
  watches: Watch[]
  link: Link
  selection: Selection
  select: (selection: Selection) => void
  prices: boolean
  priceToggle: ReactNode
}

export function Dashboard({ watches, link, selection, select, prices, priceToggle }: DashboardProps) {
  const day = today()
  const stats = useMemo(() => overview(watches, day), [watches, day])
  const thisYear = Number(day.slice(0, 4))
  const firstYear = Number(stats.events[0]?.day.slice(0, 4) ?? thisYear)
  const year =
    firstYear === thisYear
      ? thisYear
      : selection.year && selection.year >= firstYear && selection.year <= thisYear
        ? selection.year
        : null
  const data = useMemo(() => timeline(stats.events, day, year), [stats, day, year])
  const { periods } = data
  let index = periods.findIndex((p) => p.name === selection.period)
  if (index < 0)
    index = Math.max(
      0,
      periods.findLastIndex((p) => p.events.length > 0),
    )
  const period = periods[index]
  const current = index === periods.length - 1 && (year === null || year === thisYear)
  function choose(i: number) {
    if (i !== index) select({ year, period: periods[i].name })
  }
  const dated = stats.events.length > 0
  const tracked = stats.trackedCount > 0

  return (
    <div className="dashboard">
      <WatchSummary stats={stats} priceToggle={priceToggle} />
      <section className="history" aria-labelledby="history-title">
        <div className="dash-heading">
          <h2 id="history-title">Collection history</h2>
          {dated && (
            <div className="period">
              {firstYear < thisYear && (
                <div className="select-wrap range">
                  <select
                    aria-label="Chart range"
                    value={year ?? ''}
                    onChange={(e) => select({ year: Number(e.target.value) || null })}
                  >
                    <option value="">All years</option>
                    {Array.from({ length: thisYear - firstYear + 1 }, (_, i) => (
                      <option key={i} value={thisYear - i}>
                        {thisYear - i}
                      </option>
                    ))}
                  </select>
                  <ChevronDown />
                  <CalendarDays />
                </div>
              )}
              <button
                className="icon"
                aria-label="Previous period"
                disabled={!index}
                onClick={() => choose(index - 1)}
              >
                <ChevronLeft />
              </button>
              <output>{period.name}</output>
              <button
                className="icon"
                aria-label="Next period"
                disabled={index === periods.length - 1}
                onClick={() => choose(index + 1)}
              >
                <ChevronRight />
              </button>
            </div>
          )}
        </div>
        <div className="split">
          {tracked ? (
            <Chart data={data} index={index} choose={choose} />
          ) : (
            <p className="annotation">
              Add purchase dates to see your collection history. Archived watches also need a sale date.
            </p>
          )}
          {dated && (
            <Activity period={period} stats={stats} asOf={current ? day : undefined} link={link} />
          )}
        </div>
        {tracked && stats.undated > 0 && (
          <p className="annotation">
            The line and watch count cover {stats.trackedCount} of {stats.paid.count} watches with
            complete dates. The list includes every dated purchase and sale.
          </p>
        )}
      </section>
      {prices && (
        <section className="money" aria-labelledby="finances-title">
          <div className="dash-heading">
            <h2 id="finances-title">Finances</h2>
            {dated && !stats.undated && <span>Since {firstYear}</span>}
          </div>
          <div className="split">
            <FinanceSummary stats={stats} />
            {dated && (
              <div className="cash">
                {periods.some((p) => p.paid.known || p.proceeds.known) ? (
                  <>
                    <div className="dash-heading">
                      <div className="legend">
                        <span>Purchases</span>
                        <span>Sales</span>
                      </div>
                      <span>{year ? 'By month' : 'By year'}</span>
                    </div>
                    <Chart data={data} index={index} choose={choose} cash />
                    <p className="cashline">
                      {period.name} · {cashSummary(period)}
                    </p>
                    {(stats.undated > 0 ||
                      stats.paid.known < stats.paid.count ||
                      stats.proceeds.known < stats.proceeds.count) && (
                      <p className="annotation">
                        Bars include only transactions with a date and a price.
                      </p>
                    )}
                  </>
                ) : (
                  <p className="annotation">
                    No purchases or sales with both a date and a price in this range.
                  </p>
                )}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  )
}
