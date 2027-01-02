import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronRight, X } from 'lucide-react'
import { euroAmount } from '../shared/price.ts'
import type { useNavigation } from './navigation.ts'
import type { Group } from './breakdowns.ts'
import { Portrait } from './Photos.tsx'
import { WatchLabel } from './Record.tsx'
import './breakdown.css'

type Link = ReturnType<typeof useNavigation>['link']
type Bin = Group & { left?: string; right?: string }
type Props = {
  title: string
  groups: Bin[]
  total: number
  link: Link
  kind?: 'columns' | 'ring' | 'rank'
  unit?: string
  financial?: boolean
}

function count(n: number) {
  return n + (n === 1 ? ' watch' : ' watches')
}

function WatchGroup({
  title,
  groups,
  link,
  financial,
  trigger,
  close,
}: Pick<Props, 'title' | 'groups' | 'link' | 'financial'> & { trigger: string; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    ref.current!.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      className="watch-group"
      aria-labelledby="group-title"
      onClose={close}
      onClick={(event) => {
        if (event.target === event.currentTarget) ref.current!.close()
      }}
    >
      <div>
        <div className="dash-heading">
          <h2 id="group-title">{title}</h2>
          <button className="icon" aria-label="Close" onClick={() => ref.current!.close()}>
            <X />
          </button>
        </div>
        {groups.map(({ label, watches, cents }) => (
          <section key={label}>
            <h3>
              {label}{' '}
              <span>
                {count(watches.length)}
                {cents !== undefined && ' · ' + euroAmount(cents) + ' €'}
              </span>
            </h3>
            <ul>
              {watches.map((watch) => (
                <li key={watch.id}>
                  <a {...link('/watches/' + watch.id, 'push', trigger)}>
                    <span className="photo">
                      <Portrait watch={watch} thumbnail />
                    </span>
                    <div>
                      <WatchLabel watch={watch} />
                      <span className="when">
                        {financial
                          ? euroAmount(watch.priceCents!) + ' €'
                          : [watch.material, watch.diameter && watch.diameter + ' mm']
                              .filter(Boolean)
                              .join(' · ')}
                      </span>
                    </div>
                    <ChevronRight />
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </dialog>
  )
}

const colors = ['#ff9369', '#9ebed6', '#dabb83', '#83b8a8', '#b6a4ce']
const limit = 5

function Ring({
  groups,
  known,
  open,
}: {
  groups: Group[]
  known: number
  open: (index: number) => void
}) {
  const [highlight, setHighlight] = useState<number>()
  const slices =
    groups.length <= limit
      ? groups
      : [
          ...groups.slice(0, limit - 1),
          {
            label: 'Other materials',
            watches: groups.slice(limit - 1).flatMap((group) => group.watches),
          },
        ]
  let offset = 0
  return (
    <div className="material-ring">
      <div className="donut" aria-hidden="true">
        <svg viewBox="0 0 100 100">
          {slices.map(({ watches }, index) => {
            const start = offset
            const length = (100 * watches.length) / known
            offset += length
            const gap = slices.length === 1 ? 0 : Math.min(0.65, length / 4)
            return (
              <circle
                key={index}
                cx="50"
                cy="50"
                r="43"
                fill="none"
                stroke={colors[index]}
                opacity={highlight === undefined || highlight === index ? 1 : 0.4}
                strokeWidth="12"
                pathLength="100"
                strokeDasharray={length - gap + ' ' + (100 - length + gap)}
                transform={'rotate(' + start * 3.6 + ' 50 50)'}
                onMouseEnter={() => setHighlight(index)}
                onMouseLeave={() => setHighlight(undefined)}
                onClick={() => open(index)}
              />
            )
          })}
        </svg>
        <div>
          {highlight === undefined
            ? known
            : Math.round((100 * slices[highlight].watches.length) / known) + '%'}
          <small>
            {highlight === undefined
              ? known === 1
                ? 'watch'
                : 'watches'
              : count(slices[highlight].watches.length)}
          </small>
        </div>
      </div>
      <div>
        {slices.map(({ label, watches }, index) => (
          <button
            key={index}
            aria-haspopup="dialog"
            id={'material-' + index}
            title={label}
            onFocus={() => setHighlight(index)}
            onBlur={() => setHighlight(undefined)}
            onMouseEnter={() => setHighlight(index)}
            onMouseLeave={() => setHighlight(undefined)}
            onClick={() => open(index)}
          >
            <span className="swatch" style={{ background: colors[index] }} />
            <span>{label}</span>
            <b>{watches.length}</b>
          </button>
        ))}
      </div>
    </div>
  )
}

function tick(text: string) {
  if (text.startsWith('€') && Number(text.slice(1)) >= 1000) return Number(text.slice(1)) / 1000 + 'k'
  return text.replace(' mm', '').replace('€', '')
}

export function Breakdown({ title, groups, total, kind = 'rank', unit, link, financial }: Props) {
  const [detail, setDetail] = useState<{ groups: Group[]; trigger: string }>()
  if (!groups.length) return null
  const known = groups.reduce((n, group) => n + group.watches.length, 0)
  const id = title.toLowerCase().replaceAll(' ', '-')
  const value = (group: Group) =>
    group.cents === undefined ? group.watches.length : Number(group.cents)
  const peak = groups.reduce((n, group) => Math.max(n, value(group)), 1)
  const sum = groups.reduce((n, group) => n + value(group), 0)
  const showAll = kind === 'rank' && groups.length > limit
  return (
    <section className="breakdown" aria-label={title}>
      <div className="dash-heading">
        <h3>
          {title}
          {unit && ' (' + unit + ')'}
        </h3>
        {showAll && (
          <button
            className="all-groups"
            id={id + '-all'}
            aria-haspopup="dialog"
            onClick={() => setDetail({ groups, trigger: id + '-all' })}
          >
            All {groups.length} <ChevronRight />
          </button>
        )}
        {!showAll && known < total && (
          <span>
            {known} of {total}
          </span>
        )}
      </div>
      {kind === 'ring' ? (
        <Ring
          groups={groups}
          known={known}
          open={(index) =>
            setDetail({
              groups:
                index === limit - 1 && groups.length > limit ? groups.slice(index) : [groups[index]],
              trigger: 'material-' + index,
            })
          }
        />
      ) : kind === 'columns' ? (
        <div className="columns" data-bands={unit ? true : undefined}>
          {groups.map((group, i) => {
            const n = group.watches.length
            const trigger = id + '-' + i
            const description = group.label + ' · ' + count(n)
            return (
              <button
                key={group.label}
                id={trigger}
                disabled={!n}
                aria-label={description}
                title={description}
                aria-haspopup="dialog"
                onClick={() => setDetail({ groups: [group], trigger })}
              >
                <span className="column" style={{ height: (100 * n) / peak + '%' }}>
                  {n > 0 && <b>{n}</b>}
                </span>
                {unit && groups.length > 1 ? (
                  <>
                    {group.left && <span className="edge">{tick(group.left)}</span>}
                    {i === groups.length - 1 && group.right && (
                      <span className="edge end">{tick(group.right)}</span>
                    )}
                  </>
                ) : (
                  <span className="column-tick">{group.label}</span>
                )}
              </button>
            )
          })}
        </div>
      ) : (
        <div className="ranking">
          {groups.slice(0, limit).map((group, i) => {
            const trigger = id + '-' + i
            return (
              <button
                key={group.label}
                id={trigger}
                aria-haspopup="dialog"
                title={group.label}
                onClick={() => setDetail({ groups: [group], trigger })}
              >
                <span>{group.label}</span>
                <span className="track">
                  <span style={{ width: (100 * value(group)) / peak + '%' }} />
                </span>
                <b>
                  {group.cents === undefined ? group.watches.length : euroAmount(group.cents) + ' €'}
                </b>
                <span className="share">{sum ? Math.round((100 * value(group)) / sum) + '%' : '—'}</span>
              </button>
            )
          })}
        </div>
      )}
      {showAll && known < total && (
        <p className="chart-note">
          {known} of {count(total)}
        </p>
      )}
      {detail && (
        <WatchGroup
          title={title}
          groups={detail.groups}
          link={link}
          financial={financial}
          trigger={detail.trigger}
          close={() => setDetail(undefined)}
        />
      )}
    </section>
  )
}
