import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Archive,
  Bookmark,
  ChartNoAxesCombined,
  ChevronLeft,
  Eye,
  EyeOff,
  Plus,
  Search,
  WatchIcon,
  X,
} from 'lucide-react'
import {
  emptySale,
  hasSale,
  sectionKeys,
  sections,
  type Watch,
  type Section,
  type WatchInput,
} from '../shared/model.ts'
import { suggestions } from '../shared/choices.ts'
import { api, isConflict, message, unconfirmed } from './api.ts'
import { Dashboard, type Selection } from './Dashboard.tsx'
import { Details, Editor, WatchLabel } from './Record.tsx'
import { SortPicker, useSectionSort } from './Sort.tsx'
import { Gallery, Portrait } from './Photos.tsx'
import { useNavigation } from './navigation.ts'
import './style.css'

const emptySections = {
  home: {
    Icon: ChartNoAxesCombined,
    title: 'Add your first watch',
    description: 'Add a watch to track your collection over time, or record a past sale in Archive.',
    action: 'Add watch',
  },
  collection: {
    Icon: WatchIcon,
    title: 'Add your first watch',
    description: 'Only the brand and model are required.',
    action: 'Add watch',
  },
  wishlist: {
    Icon: Bookmark,
    title: 'Save a watch for later',
    description: 'Move it to Collection when you buy it.',
    action: 'Add to wishlist',
  },
  archive: {
    Icon: Archive,
    title: 'Keep a record of watches you used to own',
    description: 'Move a watch here from its details, or add one you used to own.',
    action: 'Add to archive',
  },
}

function EmptySection({ section, add }: { section: keyof typeof emptySections; add: () => void }) {
  const { Icon, title, description, action } = emptySections[section]
  return (
    <section className="center" aria-labelledby="empty-title">
      <span className="dial" aria-hidden="true">
        <Icon />
      </span>
      <h1 id="empty-title">{title}</h1>
      <p>{description}</p>
      <button className="primary" onClick={add}>
        <Plus /> {action}
      </button>
    </section>
  )
}

function fold(s: string) {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, '')
}
function matches(w: Watch, q: string | null) {
  if (!q) return true
  const text = fold([w.brand, w.model, w.reference, w.year, w.material].join(' '))
  return q
    .trim()
    .split(/\s+/)
    .every((t) => text.includes(fold(t)))
}

function App() {
  const [watches, setWatches] = useState<Watch[]>([])
  const [selection, select] = useState<Selection>({ year: null })
  const [prices, showPrices] = useState(() => {
    try {
      return sessionStorage.getItem('safe-hide-prices') !== 'yes'
    } catch {
      return true
    }
  })
  function togglePrices() {
    showPrices(!prices)
    try {
      sessionStorage.setItem('safe-hide-prices', prices ? 'yes' : 'no')
    } catch {
      // The control still works when browser storage is disabled.
    }
  }
  const priceToggle = (
    <button className="plain visibility" onClick={togglePrices}>
      {prices ? <EyeOff /> : <Eye />}
      {prices ? 'Hide prices' : 'Show prices'}
    </button>
  )
  const choices = useMemo(() => suggestions(watches), [watches])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const lastDrawer = useRef('')
  const back = useRef<HTMLAnchorElement>(null)
  const [busy, lock] = useState(false)
  const [problem, setProblem] = useState<{ text: string; conflict?: boolean }>()
  const conflict = !!problem?.conflict
  const [notice, announce] = useState('')
  const { route, path, from, query, focusId, go, link, setQuery, setDirty, canLeave } = useNavigation(
    busy,
    () => {
      if (conflict) void refresh()
      announce('')
      setProblem(undefined)
    },
  )
  const watch = 'id' in route ? watches.find((w) => w.id === route.id) : undefined
  const home = route.mode === 'home'
  const hasHistory = watches.some((w) => w.status !== 'wishlist')
  const section = 'section' in route ? route.section : (watch?.status ?? 'collection')
  const listPath = '/' + section
  const backPath = from === '/' ? '/' : listPath
  const backName = backPath === '/' ? 'Home' : sections[section]
  const viewing = route.mode === 'view'
  const photo = viewing ? route.photo : undefined
  const missing = 'id' in route && !watch
  const missingPhoto = !!(photo && watch && !watch.photos.includes(photo))
  const archiving = route.mode === 'archive'
  const editing = route.mode === 'add' || route.mode === 'edit' || archiving
  const searching = query !== null && (route.mode === 'list' || route.mode === 'add')
  const error =
    conflict && watch
      ? 'This watch changed elsewhere. Return to the list to reload it.'
      : (problem?.text ?? '')
  const { inSection, order, choose } = useSectionSort(watches, section)
  // Keep the originating watch behind the dialog without using it as the new form's data.
  const record = route.mode === 'add' ? inSection.find((w) => '/watches/' + w.id === from) : watch
  const results = inSection.filter((watch) => matches(watch, query))

  function clearSearch() {
    setQuery(null)
    search.current?.focus()
  }

  async function refresh() {
    setLoading(true)
    try {
      setWatches(await api.list())
      setLoadError('')
    } catch (e) {
      setLoadError(message(e))
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    void refresh()
  }, [])
  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => announce(''), 3500)
    return () => clearTimeout(t)
  }, [notice])
  useEffect(() => {
    let title: string = home ? 'Home' : sections[section]
    if (missing) title = 'Watch not found'
    else if (missingPhoto) title = 'Photo not found'
    else if (watch)
      title = (archiving ? 'Archive ' : editing ? 'Edit ' : '') + watch.brand + ' ' + watch.model
    else if (editing) title = 'Add watch · ' + title
    document.title = loading || loadError ? 'Safe · Watch collection' : title + ' · Safe'
  }, [watch, section, home, missing, missingPhoto, editing, archiving, loading, loadError])
  useLayoutEffect(() => {
    if (loading || loadError || editing) return
    if (route.mode === 'view') {
      window.scrollTo(0, 0)
      back.current?.focus({ preventScroll: true })
      lastDrawer.current = focusId || 'drawer-' + route.id
      return
    }
    const drawer = lastDrawer.current && document.getElementById(lastDrawer.current)
    lastDrawer.current = ''
    if (drawer) drawer.focus()
    else if (searching) search.current?.focus()
  }, [watch?.id, viewing, home, editing, missingPhoto, loading, loadError, searching])
  const key = useEffectEvent((e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented || busy || loading || loadError) return
    if (viewing || missing) {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) {
        if (missingPhoto) showPhoto()
        else go(backPath, 'back')
      }
      return
    }
    if (home || editing || !inSection.length) return
    if (e.key === '/' && e.target !== search.current) {
      e.preventDefault()
      search.current?.focus()
    }
    if (e.key === 'Escape' && searching) clearSearch()
  })
  useEffect(() => {
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  function addWatch() {
    go(listPath + '/new', 'push', query)
  }
  function showPhoto(id?: string) {
    if (!watch) return
    const detail = '/watches/' + watch.id
    if (id) go(detail + '/photos/' + id, photo ? 'replace' : 'push')
    else go(detail, 'back')
  }
  function cancel() {
    if (!canLeave()) return
    if (conflict) go(listPath, 'back')
    else if (watch) go('/watches/' + watch.id, 'back')
    else go(from ?? listPath, 'back')
  }
  function remember(w: Watch) {
    setWatches((old) =>
      old.some((b) => b.id === w.id) ? old.map((b) => (b.id === w.id ? w : b)) : [w, ...old],
    )
  }
  async function write(task: () => Promise<void>) {
    if (busy) return
    lock(true)
    setProblem(undefined)
    try {
      await task()
    } catch (e) {
      let text = message(e)
      if (unconfirmed(e)) {
        text += watch ? ' Refresh to check what was saved.' : ' Retry in this form to avoid duplicates.'
      }
      setProblem({ text, conflict: isConflict(e) })
    } finally {
      lock(false)
    }
  }
  async function upload(original: Watch, files: File[]) {
    let current = original
    for (const [index, file] of files.entries()) {
      try {
        current = await api.upload(current, file)
        remember(current)
      } catch (e) {
        if (isConflict(e)) throw e
        if (unconfirmed(e)) {
          throw new Error('Watch saved. Refresh to check which photos were added. ' + message(e))
        }
        const remaining = files.length - index
        throw new Error(
          'Watch saved. ' +
            (remaining === 1 ? 'One photo' : remaining + ' photos') +
            ' could not be added. ' +
            message(e),
        )
      }
    }
  }
  function save(input: WatchInput, files: File[], token?: string) {
    void write(async () => {
      let updated: Watch
      if (token) updated = await api.create(input, token)
      else if (watch) updated = await api.update(watch, input)
      else return
      remember(updated)
      go('/watches/' + updated.id, watch ? 'back' : 'replace')
      await upload(updated, files)
    })
  }
  function change(action: () => Promise<Watch>) {
    void write(async () => remember(await action()))
  }
  function move(status: Section) {
    if (!watch || status === watch.status) return
    if (status === 'archive') {
      go('/watches/' + watch.id + '/archive')
      return
    }
    if (
      hasSale(watch) &&
      !window.confirm(
        'Move ' +
          watch.model +
          ' to ' +
          sections[status] +
          '?\n\nThis clears the sale details. Your purchase details will stay.',
      )
    )
      return
    change(() => api.update(watch, { ...watch, ...emptySale, status }))
  }
  function remove(w: Watch) {
    if (
      window.confirm(
        'Permanently delete ' + w.brand + ' ' + w.model + ' and all its photos? This cannot be undone.',
      )
    ) {
      void write(async () => {
        await api.remove(w)
        setWatches((old) => old.filter((item) => item.id !== w.id))
        go(listPath, 'replace')
        announce('Watch deleted')
      })
    }
  }
  return (
    <>
      <header className="mast">
        <div className="wrap">
          <a className="brand" {...link('/')}>
            <img alt="" src="/safe.svg" />
            Safe
          </a>
          <nav aria-label="Watch sections">
            <a {...link('/')} aria-current={home ? 'page' : undefined}>
              Home
            </a>
            {sectionKeys.map((s) => (
              <a
                key={s}
                {...link('/' + s)}
                aria-current={
                  !home && !missing && section === s
                    ? route.mode === 'list'
                      ? 'page'
                      : 'location'
                    : undefined
                }
              >
                {sections[s]}
                <span>{watches.filter((w) => w.status === s).length}</span>
              </a>
            ))}
          </nav>
          {!missing && (home ? hasHistory : inSection.length > 0) && (
            <div className="actions">
              {viewing && (
                <button
                  className="icon"
                  aria-label="Search watches"
                  title="Search watches"
                  disabled={busy || conflict}
                  onClick={() => {
                    lastDrawer.current = ''
                    go(listPath, 'push', '')
                  }}
                >
                  <Search />
                </button>
              )}
              <button
                className="primary"
                onClick={addWatch}
                disabled={busy || conflict || loading || !!loadError}
              >
                <Plus />
                Add watch
              </button>
            </div>
          )}
        </div>
      </header>
      <main className="wrap">
        {loading ? (
          <p className="center" role="status">
            Opening Safe…
          </p>
        ) : loadError ? (
          <div className="center">
            <p role="alert">{loadError}</p>
            <button className="outline" onClick={() => void refresh()}>
              Retry
            </button>
          </div>
        ) : home ? (
          hasHistory ? (
            <Dashboard
              prices={prices}
              priceToggle={priceToggle}
              watches={watches}
              link={link}
              selection={selection}
              select={select}
            />
          ) : (
            <EmptySection section="home" add={addWatch} />
          )
        ) : missing || missingPhoto ? (
          <div className="center">
            <h1>{watch ? 'Photo not found' : 'Watch not found'}</h1>
            <p>Check the link. The {watch ? 'photo' : 'watch'} may have been deleted.</p>
            <a className="outline" {...link(watch ? '/watches/' + watch.id : '/collection', 'back')}>
              {watch ? 'Back to watch' : 'Go to Collection'}
            </a>
          </div>
        ) : record ? (
          <section aria-labelledby="record-title">
            <div className="record-heading">
              <a ref={back} className="back" {...link(backPath, 'back')}>
                <ChevronLeft />
                Back to {backName}
              </a>
              {priceToggle}
            </div>
            <div className="record">
              <div className="content">
                {viewing && error && <p role="alert">{error}</p>}
                {viewing && busy && (
                  <p className="saving" role="status">
                    Saving…
                  </p>
                )}
                <Gallery
                  key={record.id}
                  watch={record}
                  expanded={photo}
                  showPhoto={showPhoto}
                  busy={busy || conflict}
                  change={change}
                  upload={(files) => void write(() => upload(record, files))}
                  warn={(text) => setProblem({ text })}
                />
              </div>
              <Details
                watch={record}
                prices={prices}
                busy={busy || conflict}
                edit={() => go('/watches/' + record.id + '/edit')}
                remove={() => remove(record)}
                move={move}
              />
            </div>
          </section>
        ) : !inSection.length ? (
          <EmptySection section={section} add={addWatch} />
        ) : (
          <>
            <h1>{sections[section]}</h1>
            <div className="catalogue-tools">
              <div className="search">
                <Search />
                <input
                  autoComplete="off"
                  ref={search}
                  placeholder="Search by brand, model, year or reference"
                  aria-label={'Search ' + sections[section].toLowerCase()}
                  aria-keyshortcuts="/"
                  value={query ?? ''}
                  onChange={(e) => setQuery(e.target.value)}
                />
                {query && results.length > 0 && (
                  <button className="icon" aria-label="Clear search" onClick={clearSearch}>
                    <X />
                  </button>
                )}
              </div>
              <SortPicker section={section} order={order} choose={choose} />
            </div>
            {!results.length ? (
              <div className="no-results">
                <h2>No watches match “{query}”</h2>
                <button className="outline" onClick={clearSearch}>
                  Clear search
                </button>
              </div>
            ) : (
              <ul aria-label={sections[section]} className="grid">
                {results.map((w) => (
                  <li key={w.id}>
                    <a id={'drawer-' + w.id} className="card" {...link('/watches/' + w.id)}>
                      <span className="photo">
                        <Portrait watch={w} thumbnail />
                      </span>
                      <WatchLabel watch={w} />
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </main>
      {notice && (
        <p role="status" className="notice">
          {notice}
        </p>
      )}
      {editing && !loading && !loadError && !missing && (
        <Editor
          key={path}
          setDirty={setDirty}
          suggestions={choices}
          original={watch}
          section={section}
          archiving={archiving}
          busy={busy}
          error={error}
          conflict={conflict}
          save={save}
          cancel={cancel}
        />
      )}
    </>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
