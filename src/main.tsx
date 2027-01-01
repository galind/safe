import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Plus, Search, X, ArrowLeft, ChevronRight } from 'lucide-react'
import { sections, type Watch, type Section, type WatchInput } from '../shared/model.ts'
import { api, message, RequestError } from './api.ts'
import { asInput, Details, Editor } from './Record.tsx'
import { checkFiles, Gallery, Portrait } from './Photos.tsx'
import './style.css'

const tabs = Object.keys(sections) as Section[]
const empty = {
  collection: [
    'Your first watch',
    'Start with a brand and model. Add photographs and the story behind it whenever you like.',
  ],
  wishlist: [
    'Your wishlist',
    'Save a watch you have your eye on. Move it into your collection when it arrives.',
  ],
  archive: [
    'Your archive',
    'Keep a record of watches you’ve parted with. Move one here from your collection or add it directly.',
  ],
}
function fold(s: string) {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, '')
}
function matches(w: Watch, q: string) {
  const text = fold(
    [w.brand, w.model, w.reference, w.year, w.calibre, w.movement, w.dial, w.material].join(' '),
  )
  return q
    .trim()
    .split(/\s+/)
    .every((t) => text.includes(fold(t)))
}

type Panel = 'view' | 'add' | 'edit'

function App() {
  const [watches, setWatches] = useState<Watch[]>([])
  const [section, show] = useState<Section>('collection')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [query, filter] = useState('')
  const [searching, setSearching] = useState(false)
  const search = useRef<HTMLInputElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const [panel, setPanel] = useState<Panel | null>(null)
  const [id, select] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const dirty = useRef(false)
  const createKey = useRef<string | undefined>(undefined)
  const [busy, lock] = useState(false)
  const [error, setError] = useState('')
  const [conflict, stale] = useState(false)
  const watch = watches.find((w) => w.id === id)
  const [notice, announce] = useState('')
  const inSection = watches.filter((w) => w.status === section)
  const results = inSection.filter((w) => matches(w, query))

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
    if (!panel) {
      dialog.current?.close()
      return
    }
    const el = dialog.current!
    el.showModal()
    el.scrollTop = 0
    if (panel === 'view') el.querySelector<HTMLButtonElement>('.close')?.focus()
    else el.querySelector<HTMLInputElement>('input[name=brand]')?.focus()
  }, [panel])
  useEffect(() => {
    if (searching) search.current?.focus()
  }, [searching])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (!watches.length || panel || e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented) return
      if (e.key === '/' && !searching) {
        e.preventDefault()
        setSearching(true)
      }
      if (e.key === 'Escape' && searching) {
        endSearch()
        trigger.current?.focus()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [panel, searching, watches.length])
  function endSearch() {
    filter('')
    setSearching(false)
  }
  function open(next: Panel | null, w?: Watch) {
    dirty.current = false
    createKey.current =
      next === 'add'
        ? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
            b.toString(16).padStart(2, '0'),
          ).join('')
        : undefined
    announce('')
    setError('')
    stale(false)
    select(w?.id ?? '')
    setPanel(next)
  }
  function cancel() {
    if (busy || (dirty.current && !window.confirm('Discard your changes?'))) return
    if (conflict) {
      open(null)
      void refresh()
      return
    }
    if (panel === 'edit') open('view', watch)
    else open(null)
  }
  function remember(w: Watch) {
    setWatches((old) =>
      old.some((b) => b.id === w.id) ? old.map((b) => (b.id === w.id ? w : b)) : [w, ...old],
    )
  }
  async function write(task: () => Promise<void>) {
    if (busy) return
    lock(true)
    setError('')
    try {
      await task()
    } catch (e) {
      if (e instanceof RequestError && (e.status === 409 || e.status === 404)) {
        stale(true)
        setError(
          panel === 'add'
            ? e.message
            : 'This watch changed elsewhere. Close to reload the collection before editing again.',
        )
      } else setError(message(e))
    } finally {
      lock(false)
    }
  }
  async function upload(original: Watch, files: File[]) {
    const problem = checkFiles(files, original.photos.length)
    if (problem) {
      setError(problem)
      return
    }
    let current = original
    for (const [index, file] of files.entries()) {
      try {
        current = await api.upload(current, file)
        remember(current)
      } catch (e) {
        if (e instanceof RequestError && (e.status === 409 || e.status === 404)) throw e
        const remaining = files.length - index
        setError(
          'Watch saved. ' +
            (remaining === 1 ? 'One photo' : remaining + ' photos') +
            ' could not be added. ' +
            message(e),
        )
        return
      }
    }
  }
  function save(input: WatchInput, files: File[]) {
    void write(async () => {
      const updated = await api.save(input, panel === 'edit' ? watch : undefined, createKey.current)
      remember(updated)
      show(updated.status)
      if (!matches(updated, query)) endSearch()
      open('view', updated)
      await upload(updated, files)
    })
  }
  function change(action: () => Promise<Watch>) {
    void write(async () => {
      const updated = await action()
      remember(updated)
      show(updated.status)
    })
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
        open(null)
        endSearch()
        announce('Watch deleted')
      })
    }
  }
  const first = !loading && !loadError && !inSection.length
  return (
    <>
      <header className="mast">
        <div className="wrap">
          <div className="brand">
            <img alt="" src="/safe.svg" />
            Safe
          </div>
          <nav aria-label="Watch sections">
            {tabs.map((s) => (
              <button
                key={s}
                aria-pressed={section === s}
                onClick={() => {
                  show(s)
                  endSearch()
                }}
              >
                {sections[s]}
                <span>{watches.filter((w) => w.status === s).length}</span>
              </button>
            ))}
          </nav>
          <div className="actions">
            {watches.length > 0 && (
              <button
                ref={trigger}
                className="icon"
                aria-label="Search watches"
                title="Search watches (/)"
                aria-expanded={searching}
                onClick={() => (searching ? endSearch() : setSearching(true))}
              >
                <Search />
              </button>
            )}
            <button className="primary" onClick={() => open('add')} disabled={loading || !!loadError}>
              <Plus />
              Add watch
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        {searching && (
          <div className="search">
            <Search />
            <input
              autoComplete="off"
              ref={search}
              placeholder={'Search ' + sections[section].toLowerCase()}
              aria-label={'Search ' + sections[section].toLowerCase()}
              value={query}
              onChange={(e) => filter(e.target.value)}
            />
            <button
              className="icon"
              aria-label="Close search"
              onClick={() => {
                endSearch()
                trigger.current?.focus()
              }}
            >
              <X />
            </button>
          </div>
        )}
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
        ) : first ? (
          <section className="empty">
            <img src="/first-watch.webp" alt="" />
            <div>
              <h1>{empty[section][0]}</h1>
              <p>{empty[section][1]}</p>
              <button className="begin" onClick={() => open('add')}>
                {section === 'collection'
                  ? 'Add your first watch'
                  : 'Add to ' + sections[section].toLowerCase()}
                <ChevronRight />
              </button>
            </div>
          </section>
        ) : !results.length ? (
          <div className="center">
            <h1>No matches</h1>
            <p>Try a brand, model or reference.</p>
            <button className="outline" onClick={endSearch}>
              Clear search
            </button>
          </div>
        ) : (
          <ul aria-label={sections[section]} className="grid">
            {results.map((w) => (
              <li key={w.id}>
                <button className="card" onClick={() => open('view', w)}>
                  <div className="photo">
                    <Portrait watch={w} thumbnail />
                  </div>
                  <span className="eyebrow">{w.brand}</span>
                  <strong>{w.model}</strong>
                  {(w.reference || w.year) && (
                    <span className="ref">{[w.reference, w.year].filter(Boolean).join('  ·  ')}</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </main>
      {notice && (
        <p role="status" className="notice">
          {notice}
        </p>
      )}
      <dialog
        ref={dialog}
        aria-labelledby="record-title"
        className={'panel ' + (panel || '')}
        onCancel={(e) => {
          if (e.target !== e.currentTarget) return
          e.preventDefault()
          cancel()
        }}
        onClick={(e) => {
          if (e.target === dialog.current) {
            const r = e.currentTarget.getBoundingClientRect()
            if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
              cancel()
          }
        }}
      >
        <button
          className="icon close"
          onClick={cancel}
          aria-label={panel === 'edit' ? 'Back to watch' : 'Close'}
          disabled={busy}
        >
          {panel === 'edit' ? <ArrowLeft /> : <X />}
        </button>
        {panel === 'view' && watch ? (
          <div className="record">
            <div className="content">
              {error && <p role="alert">{error}</p>}
              {busy && (
                <p className="saving" role="status">
                  Saving…
                </p>
              )}
              <Gallery
                watch={watch}
                busy={busy || conflict}
                change={change}
                upload={(files) => void write(() => upload(watch, files))}
                confirmRemove={(photo) => {
                  if (window.confirm('Permanently remove this photo?'))
                    change(() => api.removePhoto(watch, photo))
                }}
              />
            </div>
            <Details
              watch={watch}
              busy={busy || conflict}
              edit={() => open('edit', watch)}
              remove={() => remove(watch)}
              move={(status) => change(() => api.save({ ...asInput(watch), status }, watch))}
            />
          </div>
        ) : (
          panel && (
            <Editor
              original={panel === 'edit' ? watch : undefined}
              section={section}
              busy={busy}
              error={error}
              conflict={conflict}
              save={save}
              cancel={cancel}
              dirty={() => {
                dirty.current = true
              }}
            />
          )
        )}
      </dialog>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
