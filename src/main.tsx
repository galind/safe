import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Plus, Search, X, ArrowLeft, ChevronLeft } from 'lucide-react'
import { blankWatch, sections, type Watch, type Section, type WatchInput } from '../shared/model.ts'
import { api, message, RequestError } from './api.ts'
import { asInput, Details, DrawerNumber, Editor, FirstWatch } from './Record.tsx'
import { checkFiles, Gallery, Portrait } from './Photos.tsx'
import './style.css'

const tabs = Object.keys(sections) as Section[]
// The inline form and full editor share a save key, including after a lost reply.
function newDraft(section: Section) {
  const token = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')
  return { input: blankWatch(section), token }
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
  const [drafts, setDrafts] = useState(() => ({
    collection: newDraft('collection'),
    wishlist: newDraft('wishlist'),
    archive: newDraft('archive'),
  }))
  const draft = drafts[section]
  const lastDrawer = useRef('')
  const back = useRef<HTMLButtonElement>(null)
  const [busy, lock] = useState(false)
  const [error, setError] = useState('')
  const [conflict, stale] = useState(false)
  const watch = watches.find((w) => w.id === id)
  const [notice, announce] = useState('')
  const inSection = watches.filter((w) => w.status === section)
  const results = inSection
    .map((watch, index) => ({ watch, position: index + 1 }))
    .filter(({ watch }) => matches(watch, query))
  const viewing = panel === 'view'
  const editing = panel === 'add' || panel === 'edit'

  function clearDraft() {
    setDrafts({ ...drafts, [section]: newDraft(section) })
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
    const el = dialog.current!
    if (editing) {
      el.showModal()
      el.scrollTop = 0
      el.querySelector<HTMLInputElement>('input[name=brand]')?.focus()
    } else {
      el.close()
      if (viewing) {
        window.scrollTo(0, 0)
        back.current?.focus({ preventScroll: true })
        lastDrawer.current = id
      } else if (lastDrawer.current) {
        document.getElementById('drawer-' + lastDrawer.current)?.focus()
        lastDrawer.current = ''
      }
    }
  }, [editing, viewing, id])
  useEffect(() => {
    if (searching && !viewing) search.current?.focus()
  }, [searching, viewing])
  const key = useEffectEvent((e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented || editing) return
    if (viewing) {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) cancel()
      return
    }
    if (!inSection.length) return
    if (e.key === '/' && !searching) {
      e.preventDefault()
      setSearching(true)
    }
    if (e.key === 'Escape' && searching) {
      endSearch()
      trigger.current?.focus()
    }
  })
  useEffect(() => {
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  function endSearch() {
    filter('')
    setSearching(false)
  }
  function open(next: Panel | null, w?: Watch) {
    dirty.current = false
    announce('')
    setError('')
    stale(false)
    select(w?.id ?? '')
    setPanel(next)
  }
  function cancel() {
    if (busy || (dirty.current && !window.confirm('Discard your changes?'))) return
    if (conflict) {
      if (!panel || panel === 'add') clearDraft()
      endSearch()
      open(null)
      void refresh()
      return
    }
    if (panel === 'add' && inSection.length) clearDraft()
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
          panel === null
            ? 'This watch was already saved. Reload the collection to see the latest version.'
            : panel === 'add'
              ? e.message
              : 'This watch changed elsewhere. Return to the list to reload it.',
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
      const updated =
        panel === 'edit' ? await api.save(input, watch) : await api.save(input, undefined, draft.token)
      if (panel !== 'edit') clearDraft()
      remember(updated)
      show(updated.status)
      if (updated.status !== section || !matches(updated, query)) endSearch()
      open('view', updated)
      await upload(updated, files)
    })
  }
  function change(action: () => Promise<Watch>) {
    void write(async () => {
      const updated = await action()
      if (updated.status !== section) endSearch()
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
                disabled={busy}
                onClick={() => {
                  if (conflict) cancel()
                  else open(null)
                  show(s)
                  endSearch()
                }}
              >
                {sections[s]}
                <span>{watches.filter((w) => w.status === s).length}</span>
              </button>
            ))}
          </nav>
          {inSection.length > 0 && (
            <div className="actions">
              <button
                ref={trigger}
                className="icon"
                aria-label="Search watches"
                title="Search watches (/)"
                disabled={busy || conflict}
                aria-expanded={searching && !viewing}
                onClick={() => {
                  if (viewing) open(null)
                  if (searching && !viewing) endSearch()
                  else setSearching(true)
                }}
              >
                <Search />
              </button>
              <button
                className="primary"
                onClick={() => open('add')}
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
        {searching && !viewing && (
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
        ) : viewing && watch ? (
          <section aria-labelledby="record-title">
            <button
              ref={back}
              className="back"
              onClick={cancel}
              disabled={busy}
              aria-label={'Back to ' + sections[section]}
            >
              <ChevronLeft />
              {sections[section]}
            </button>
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
          </section>
        ) : first ? (
          <FirstWatch
            values={draft.input}
            change={(input) => setDrafts({ ...drafts, [section]: { ...draft, input } })}
            busy={busy}
            error={editing ? '' : error}
            conflict={conflict}
            save={save}
            expand={() => open('add')}
            reload={cancel}
          />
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
            {results.map(({ watch: w, position }) => (
              <li key={w.id}>
                <button id={'drawer-' + w.id} className="card" onClick={() => open('view', w)}>
                  <span className="photo">
                    <Portrait watch={w} thumbnail />
                  </span>
                  <span className="drawer-label">
                    <span className="sr-only">Drawer {position} </span>
                    <DrawerNumber position={position} />
                    <span className="maker">{w.brand}</span>
                    <strong>{w.model}</strong>
                    <span className="stamp">
                      <span>{w.reference || '—'}</span>
                      <span>{w.year || '—'}</span>
                    </span>
                  </span>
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
        {editing && (
          <Editor
            original={panel === 'edit' ? watch : undefined}
            initial={draft.input}
            busy={busy}
            error={error}
            conflict={conflict}
            save={save}
            cancel={cancel}
            dirty={() => {
              dirty.current = true
            }}
          />
        )}
      </dialog>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
