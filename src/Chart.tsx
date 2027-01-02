import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { euroAmount } from '../shared/price.ts'
import type { Timeline } from './statistics.ts'

type Props = {
  data: Timeline
  index: number
  choose: (index: number) => void
  cash?: boolean
}

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 })

function scale(peak: number, cash: boolean) {
  if (cash && !peak) return { max: 1, labels: ['€0'] }
  // Round to whole pieces or cents and keep between two and five grid lines.
  const unit = 10 ** Math.floor(Math.log10(Math.max(peak / 4, 1)))
  const step = [1, 2, 2.5, 5, 10].map((n) => Math.ceil(n * unit)).find((n) => n * 4 >= peak)!
  const lines = Math.max(1, Math.ceil(peak / step))
  const labels = Array.from({ length: lines + 1 }, (_, i) =>
    cash ? '€' + compact.format((i * step) / 100) : String(i * step),
  )
  return { max: step * lines, labels }
}

function cashValue(cents: bigint | null) {
  return cents === null ? 'unknown' : euroAmount(cents) + ' €'
}

const tickSpacing = 34

function axisTicks(ranges: { start: number; end: number }[], selected: number, width: number) {
  // A partial year can be narrower than its label. Keep the selected label
  // visible and space the others by their actual distance on screen.
  const inset = 5 / width
  const gap = tickSpacing / width
  const centers = ranges.map(({ start, end }) => Math.min(1 - inset, Math.max(inset, (start + end) / 2)))
  const ticks = []
  let previous = -Infinity
  for (const [i, x] of centers.entries()) {
    if (i !== selected && (x - previous < gap || Math.abs(x - centers[selected]) < gap)) continue
    ticks.push({ i, x })
    previous = x
  }
  return ticks
}

export function Chart({ data, index, choose, cash = false }: Props) {
  const { periods, opening, steps } = data
  const count = periods.length
  const selected = periods[index]
  const plot = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(plot.current!)
    return () => observer.disconnect()
  }, [])
  // Cash bars compare totals in equal slots. Only the line measures elapsed time.
  const ranges = cash ? periods.map((_, i) => ({ start: i / count, end: (i + 1) / count })) : periods
  const { start, end } = ranges[index]
  const ticks = axisTicks(ranges, index, width || 320)
  const peak = cash
    ? periods.reduce((n, p) => Math.max(n, Number(p.paid.cents), Number(p.proceeds.cents)), 0)
    : steps.reduce((n, p) => Math.max(n, p.owned), opening)
  const { max, labels } = scale(peak, cash)
  const y = (value: number) => 100 - (100 * value) / max
  const path = cash
    ? ''
    : 'M0 ' + y(opening) + steps.map((s) => ' H' + 100 * s.x + ' V' + y(s.owned)).join('') + ' H100'
  function point(e: PointerEvent<HTMLDivElement>) {
    const bounds = plot.current!.getBoundingClientRect()
    const fraction = (e.clientX - bounds.left) / bounds.width
    // Let a tap on the label select even a one-day period.
    if (e.clientY >= bounds.bottom) {
      const tick = ticks.find((t) => Math.abs(t.x - fraction) * bounds.width < tickSpacing / 2)
      if (tick) return choose(tick.i)
    }
    const i = ranges.findLastIndex((range) => range.start <= fraction)
    choose(Math.max(0, i))
  }
  const description = cash
    ? `${selected.name}, purchases ${cashValue(selected.paid.cents)}, sales ${cashValue(selected.proceeds.cents)}`
    : `${selected.name}, ${selected.owned} owned, ${selected.paid.count} bought, ${selected.proceeds.count} sold`
  return (
    <div
      className="chart"
      role="slider"
      aria-label={cash ? 'Cash flow period' : 'Ownership period'}
      tabIndex={0}
      aria-valuemin={1}
      aria-valuemax={count}
      aria-valuenow={index + 1}
      aria-valuetext={description}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        if (e.pointerType !== 'touch') point(e)
      }}
      onPointerUp={(e) => {
        if (e.pointerType === 'touch') point(e)
      }}
      onPointerMove={(e) => {
        if (e.pointerType !== 'touch' && e.currentTarget.hasPointerCapture(e.pointerId)) point(e)
      }}
      onKeyDown={(e) => {
        let next = index
        switch (e.key) {
          case 'ArrowDown':
          case 'ArrowLeft':
            next--
            break
          case 'ArrowUp':
          case 'ArrowRight':
            next++
            break
          case 'Home':
            next = 0
            break
          case 'End':
            next = count - 1
            break
          default:
            return
        }
        e.preventDefault()
        choose(Math.min(count - 1, Math.max(0, next)))
      }}
    >
      <div className="plot" ref={plot} aria-hidden="true">
        {labels.map((label, i) => (
          <div
            className="gridline"
            key={i}
            style={{ bottom: (100 * i) / Math.max(1, labels.length - 1) + '%' }}
          >
            <span>{label}</span>
          </div>
        ))}
        {count > 1 && (
          <div
            className="selection"
            style={{ left: start * 100 + '%', width: (end - start) * 100 + '%' }}
          />
        )}
        {cash ? (
          <div className="bars">
            {periods.map((p, i) => (
              <div key={i}>
                {[p.paid, p.proceeds].map((total, j) => (
                  <span
                    key={j}
                    style={{
                      height: (100 * Number(total.cents)) / max + '%',
                      minHeight: total.cents ? 2 : 0,
                    }}
                  />
                ))}
              </div>
            ))}
          </div>
        ) : (
          <>
            <svg viewBox="0 0 100 100" preserveAspectRatio="none">
              <defs>
                <linearGradient id="wash" x1="0" x2="0" y1="0" y2="1">
                  <stop stopColor="currentColor" stopOpacity=".19" />
                  <stop offset="1" stopColor="currentColor" stopOpacity=".015" />
                </linearGradient>
              </defs>
              <path d={path + ' V100 H0 Z'} fill="url(#wash)" />
              <path
                d={path}
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            <span className="marker" style={{ left: end * 100 + '%', top: y(selected.owned) + '%' }}>
              <b>{selected.owned}</b>
            </span>
          </>
        )}
        {ticks.map(({ i, x }) => (
          <span className={i === index ? 'tick active' : 'tick'} key={i} style={{ left: x * 100 + '%' }}>
            {periods[i].label}
          </span>
        ))}
      </div>
    </div>
  )
}
