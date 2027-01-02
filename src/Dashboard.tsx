import { useMemo, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, Eye, EyeOff } from 'lucide-react'
import type { Watch } from '../shared/model.ts'
import { euroAmount } from '../shared/price.ts'
import type { useNavigation } from './navigation.ts'
import { today } from './date.ts'
import { overview, timeline, type Period, type Total } from './statistics.ts'
import { Chart } from './Chart.tsx'
import './dashboard.css'

export type Selection = { year: number | null; period?: string }
type Link = ReturnType<typeof useNavigation>['link']
type Stats = ReturnType<typeof overview>

function money(cents: number | bigint | null, signed = false) {
  if (cents === null) return '—'
  return (signed && cents > 0n ? '+' : '') + euroAmount(cents) + ' €'
}

function coverage({ known, count }: Total) {
  return known < count ? `${known} of ${count} prices` : ''
}

function Summary({ stats, prices }: { stats: Stats; prices: boolean }) {
  const { count, brands, age, years, retained, paid } = stats
  const largeAmounts = prices && paid.cents !== null && paid.cents >= 100_000_000n
  return (
    <dl className={largeAmounts ? 'metrics wide' : 'metrics'} aria-label="Collection summary">
      <div>
        <dt>Owned now</dt>
        <dd>{count}</dd>
        <dd>
          {brands} {brands === 1 ? 'brand' : 'brands'}
        </dd>
      </div>
      <div>
        <dt>Average watch age</dt>
        <dd>
          {age === null ? (
            '—'
          ) : (
            <>
              {Number(age.toFixed(1))} <small>yr</small>
            </>
          )}
        </dd>
        <dd>{years < count ? `${years} of ${count} years known` : 'From production year'}</dd>
      </div>
      {prices && (
        <>
          <div>
            <dt>Collection cost</dt>
            <dd>{money(retained.cents)}</dd>
            <dd>
              {coverage(retained) ? 'Still held · ' + coverage(retained) : 'Paid for watches still held'}
            </dd>
          </div>
          <div>
            <dt>Total paid</dt>
            <dd>{money(paid.cents)}</dd>
            <dd>{coverage(paid) || 'Including archived watches'}</dd>
          </div>
        </>
      )}
    </dl>
  )
}

function Finances({ stats }: { stats: Stats }) {
  const { paid, proceeds, realized, net } = stats
  const partial = coverage(paid) || coverage(proceeds)
  return (
    <section className="finances" aria-labelledby="finances-title">
      <h2 id="finances-title">Lifetime finances</h2>
      <dl>
        <div>
          <dt>
            Purchases <small>{coverage(paid)}</small>
          </dt>
          <dd>{money(paid.cents)}</dd>
        </div>
        <div>
          <dt>
            Sale proceeds <small>{coverage(proceeds)}</small>
          </dt>
          <dd>{money(proceeds.cents)}</dd>
        </div>
        <div className="net">
          <dt>
            Net cash spent{' '}
            <small>{partial ? 'Known purchases less known proceeds' : 'Purchases less proceeds'}</small>
          </dt>
          <dd>{money(net)}</dd>
        </div>
        <div>
          <dt>
            Realized gain / loss{' '}
            <small>
              {realized.count
                ? `${realized.known} of ${realized.count} archived with both prices`
                : 'No archived watches'}
            </small>
          </dt>
          <dd>{money(realized.cents, true)}</dd>
        </div>
      </dl>
      {partial && (
        <p className="annotation">
          Partial totals use recorded amounts only. A dash means the amount is unknown.
        </p>
      )}
    </section>
  )
}

function Activity({ period, prices, link }: { period: Period; prices: boolean; link: Link }) {
  if (!period.events.length) return null
  return (
    <section className="activity" aria-labelledby="activity-title">
      <h2 id="activity-title">Activity in {period.name}</h2>
      <ul>
        {period.events.map(({ watch, kind, day }) => {
          const purchase = kind === 'purchase'
          const cents = purchase ? watch.priceCents : watch.salePriceCents
          return (
            <li key={watch.id + kind}>
              <a {...link('/watches/' + watch.id)} id={kind + '-' + watch.id}>
                <time dateTime={day}>{day}</time>
                <span>{purchase ? 'Bought' : 'Sold'}</span>
                <strong>
                  {watch.brand} {watch.model}
                </strong>
                {prices && <span className="amount">{money(cents)}</span>}
                <ChevronRight />
              </a>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

type DashboardProps = {
  watches: Watch[]
  link: Link
  selection: Selection
  select: (selection: Selection) => void
}

export function Dashboard({ watches, link, selection, select }: DashboardProps) {
  const day = today()
  const stats = useMemo(() => overview(watches, day), [watches, day])
  const thisYear = Number(day.slice(0, 4))
  const firstYear = Number(stats.events[0]?.day.slice(0, 4) ?? thisYear)
  const year =
    firstYear === thisYear
      ? thisYear
      : selection.year && selection.year >= firstYear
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
  const bought = period.paid.count
  const sold = period.proceeds.count
  const change = bought - sold
  const [prices, show] = useState(() => {
    try {
      return sessionStorage.getItem('safe-hide-prices') !== 'yes'
    } catch {
      return true
    }
  })
  function togglePrices() {
    show(!prices)
    try {
      sessionStorage.setItem('safe-hide-prices', prices ? 'yes' : 'no')
    } catch {
      // The control still works when browser storage is disabled.
    }
  }
  function choose(i: number) {
    if (i !== index) select({ year, period: periods[i].name })
  }
  const dated = stats.events.length > 0
  const tracked = stats.trackedCount > 0

  return (
    <div className="dashboard">
      <div className="dash-heading">
        <h1>Collection overview</h1>
        <button className="plain visibility" onClick={togglePrices}>
          {prices ? (
            <>
              <EyeOff />
              Hide prices
            </>
          ) : (
            <>
              <Eye />
              Show prices
            </>
          )}
        </button>
      </div>
      <Summary stats={stats} prices={prices} />
      <section className="history" aria-labelledby="history-title">
        <div className="dash-heading">
          <h2 id="history-title">Pieces owned</h2>
          {dated && firstYear < thisYear && (
            <div className="select-wrap">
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
            </div>
          )}
        </div>
        {tracked ? (
          <Chart data={data} index={index} choose={choose} />
        ) : (
          <p className="no-chart">
            Add purchase dates to plot your collection. Archived watches also need a sale date.
          </p>
        )}
        {dated && (
          <>
            <div className="period">
              <div className="stepper">
                <button
                  className="icon"
                  aria-label="Previous period"
                  disabled={!index}
                  onClick={() => choose(index - 1)}
                >
                  <ChevronLeft />
                </button>
                <strong>{period.name}</strong>
                <button
                  className="icon"
                  aria-label="Next period"
                  disabled={index === periods.length - 1}
                  onClick={() => choose(index + 1)}
                >
                  <ChevronRight />
                </button>
              </div>
              <dl aria-label="Period activity" aria-live="polite">
                <div>
                  <dt>Bought</dt>
                  <dd>{bought}</dd>
                </div>
                <div>
                  <dt>Sold</dt>
                  <dd>{sold}</dd>
                </div>
                <div>
                  <dt>Net change</dt>
                  <dd>
                    {change > 0 ? '+' : ''}
                    {change}
                  </dd>
                </div>
                {tracked && (
                  <div>
                    <dt>End count</dt>
                    <dd>{period.owned}</dd>
                  </div>
                )}
              </dl>
            </div>
            {stats.undated > 0 && (
              <p className="annotation">
                {tracked &&
                  `The line and end count cover ${stats.trackedCount} of ${stats.paid.count} watches with complete dates. `}
                Activity includes every dated purchase and sale through today.
              </p>
            )}
          </>
        )}
      </section>
      {prices && (
        <div className="economics">
          <Finances stats={stats} />
          {dated && (
            <section className="cash" aria-labelledby="cash-title">
              <div className="dash-heading">
                <h2 id="cash-title">{year ? year + ' cash flow' : 'Annual cash flow'}</h2>
                <span>{period.name}</span>
              </div>
              <dl className="legend">
                <div>
                  <dt>Purchases</dt>
                  <dd>{money(period.paid.cents)}</dd>
                </div>
                <div>
                  <dt>Sales</dt>
                  <dd>{money(period.proceeds.cents)}</dd>
                </div>
              </dl>
              {periods.some((p) => p.paid.known || p.proceeds.known) ? (
                <>
                  <Chart data={data} index={index} choose={choose} cash />
                  {(stats.undated > 0 || coverage(stats.paid) || coverage(stats.proceeds)) && (
                    <p className="annotation">Bars include only transactions with a date and a price.</p>
                  )}
                </>
              ) : (
                <p className="no-chart">No dated purchases or sales with prices in this range.</p>
              )}
            </section>
          )}
        </div>
      )}
      {dated && <Activity period={period} prices={prices} link={link} />}
    </div>
  )
}
