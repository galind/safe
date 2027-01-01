import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ChevronDown, Pencil, Plus, Trash2, X } from 'lucide-react'
import {
  fieldKeys,
  fields,
  limits,
  sections,
  type Field,
  type Watch,
  type WatchInput,
  type Section,
} from '../shared/model.ts'
import { PhotoPicker, Preview } from './Photos.tsx'

const groups: [string, Field[]][] = [
  ['Case', ['material', 'diameter', 'thickness', 'lugToLug', 'lugWidth', 'waterResistance']],
  ['Movement', ['movement', 'calibre', 'frequency', 'powerReserve']],
  ['Dial and strap', ['dial', 'hands', 'crystal', 'strap']],
  ['Ownership', ['acquired', 'price', 'seller', 'condition', 'box', 'papers', 'serial', 'provenance']],
  ['Notes', ['notes']],
]
const options: Partial<Record<Field, string[]>> = {
  box: ['Original', 'Replacement', 'No'],
  papers: ['Original', 'Replacement', 'No'],
}

function SectionPicker({
  value,
  choose,
  disabled = false,
}: {
  value: Section
  choose: (s: Section) => void
  disabled?: boolean
}) {
  return (
    <div className="select-wrap">
      <select
        aria-label="Section"
        value={value}
        onChange={(e) => choose(e.target.value as Section)}
        disabled={disabled}
      >
        {Object.entries(sections).map(([v, label]) => (
          <option key={v} value={v}>
            {label}
          </option>
        ))}
      </select>
      <ChevronDown />
    </div>
  )
}

export function Details({
  watch,
  busy,
  edit,
  remove,
  move,
}: {
  watch: Watch
  busy: boolean
  edit: () => void
  remove: () => void
  move: (s: Section) => void
}) {
  return (
    <div className="description">
      <div className="identity">
        <p className="maker">{watch.brand}</p>
        <h1 id="record-title">{watch.model}</h1>
        {(watch.reference || watch.year) && (
          <p className="ref">{[watch.reference, watch.year].filter(Boolean).join('  ·  ')}</p>
        )}
      </div>
      <div className="record-actions">
        <SectionPicker value={watch.status} choose={move} disabled={busy} />
        <button className="outline small" onClick={edit} disabled={busy}>
          <Pencil />
          Edit
        </button>
      </div>
      {groups.map(([group, keys]) => {
        const present = keys.filter((k) => watch[k])
        if (!present.length) return null
        return (
          <section className="facts" key={group}>
            <h2>{group}</h2>
            <dl>
              {present.map((k) => {
                const mm = fields[k].endsWith(' (mm)')
                return k === 'notes' || k === 'provenance' ? (
                  <div className="long" key={k}>
                    <dt className={k === 'notes' ? 'sr-only' : ''}>{fields[k]}</dt>
                    <dd>{watch[k]}</dd>
                  </div>
                ) : (
                  <div key={k}>
                    <dt>{fields[k].replace(' (mm)', '')}</dt>
                    <dd>
                      {watch[k]}
                      {mm && /^[0-9.,]+$/.test(watch[k]) ? ' mm' : ''}
                    </dd>
                  </div>
                )
              })}
            </dl>
          </section>
        )
      })}
      <button className="plain danger" onClick={remove} disabled={busy}>
        <Trash2 />
        Delete watch
      </button>
    </div>
  )
}

export function DrawerNumber({ position }: { position: number }) {
  return (
    <span className="plate" aria-hidden="true">
      <span>{String(position).padStart(2, '0')}</span>
    </span>
  )
}

function IdentityFields({
  values,
  change,
  showRequired = false,
}: {
  values: WatchInput
  change: (input: WatchInput) => void
  showRequired?: boolean
}) {
  return (['brand', 'model'] as const).map((field) => (
    <label key={field}>
      {fields[field]}
      {showRequired && ' *'}
      <input
        name={field}
        value={values[field]}
        required
        maxLength={limits.shortText}
        pattern=".*\S.*"
        title="Enter at least one non-space character"
        onChange={(e) => change({ ...values, [field]: e.target.value })}
      />
    </label>
  ))
}

const firstTitles = {
  collection: 'Add your first watch',
  wishlist: 'Start your wishlist',
  archive: 'Add a watch to the archive',
}

export function FirstWatch({
  values,
  change,
  busy,
  error,
  conflict,
  save,
  expand,
  reload,
}: {
  values: WatchInput
  change: (input: WatchInput) => void
  busy: boolean
  error: string
  conflict: boolean
  save: (input: WatchInput, files: File[]) => void
  expand: () => void
  reload: () => void
}) {
  return (
    <section className="entry">
      <DrawerNumber position={1} />
      <h1>{firstTitles[values.status]}</h1>
      <p>
        Add photos, specifications and notes later or{' '}
        <button className="expand" disabled={busy || conflict} onClick={expand}>
          open the full editor
        </button>
        .
      </p>
      <form
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault()
          if (!busy && !conflict) save(values, [])
        }}
      >
        <fieldset disabled={busy || conflict}>
          <IdentityFields values={values} change={change} />
          <button type="submit" className="primary">
            <Plus />
            {busy ? 'Saving…' : 'Add watch'}
          </button>
        </fieldset>
      </form>
      {error && <p role="alert">{error}</p>}
      {conflict && (
        <button className="outline" onClick={reload}>
          Reload collection
        </button>
      )}
    </section>
  )
}

type EditorProps = {
  original?: Watch
  draft: WatchInput
  busy: boolean
  error: string
  conflict: boolean
  save: (values: WatchInput, files: File[]) => void
  cancel: () => void
}

export function Editor({ original, draft, busy, error, conflict, save, cancel }: EditorProps) {
  const initial = original ?? draft
  const [values, set] = useState<WatchInput>(initial)
  const [files, queue] = useState<File[]>([])
  const [warning, warn] = useState('')
  const count = (original?.photos.length || 0) + files.length
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    el.querySelector<HTMLInputElement>('input[name=brand]')?.focus()
    return () => el.close()
  }, [])
  function close() {
    if (busy) return
    const changed =
      files.length > 0 ||
      values.status !== initial.status ||
      fieldKeys.some((key) => values[key] !== initial[key])
    if (!changed || window.confirm('Discard your changes?')) cancel()
  }

  function input(k: Field) {
    const choices = options[k]
    const long = k === 'provenance' || k === 'notes'
    const props = {
      name: k,
      value: values[k],
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
        set({ ...values, [k]: e.target.value })
      },
    }
    return (
      <label key={k} className={long ? 'span' : ''}>
        {fields[k]}
        {choices ? (
          <div className="select-wrap">
            <select {...props}>
              <option value="">Unknown</option>
              {choices.map((s) => (
                <option key={s}>{s}</option>
              ))}
              {values[k] && !choices.includes(values[k]) && <option>{values[k]}</option>}
            </select>
            <ChevronDown />
          </div>
        ) : long ? (
          <textarea {...props} rows={4} maxLength={limits.longText} />
        ) : (
          <input {...props} type={k === 'acquired' ? 'date' : 'text'} maxLength={limits.shortText} />
        )}
      </label>
    )
  }
  const form = (
    <form
      className="editor"
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault()
        if (!conflict) save(values, files)
      }}
    >
      <h1 id="record-title">{original ? 'Edit watch' : 'Add watch'}</h1>
      <fieldset disabled={busy}>
        <div className="inputs">
          <IdentityFields values={values} change={set} showRequired />
          {input('reference')}
          {input('year')}
          <label className="span">
            Section
            <SectionPicker value={values.status} choose={(status) => set({ ...values, status })} />
          </label>
        </div>
        <div className="choose-photos">
          <PhotoPicker count={count} warn={warn} choose={(added) => queue([...files, ...added])} />
          <span>
            {count
              ? `${count} of ${limits.photos} photos`
              : `JPEG, PNG or WebP · ${limits.photoSize} each`}
          </span>
        </div>
        {warning && <p role="alert">{warning}</p>}
        {files.length > 0 && (
          <div className="previews">
            {files.map((f, i) => (
              <Preview
                key={i}
                file={f}
                remove={() => {
                  warn('')
                  queue(files.filter((_, n) => n !== i))
                }}
              />
            ))}
          </div>
        )}
        {groups.map(([group, keys]) => (
          <details key={group}>
            <summary>
              {group}
              <ChevronDown />
            </summary>
            <div className="inputs">{keys.map(input)}</div>
          </details>
        ))}
      </fieldset>
      <footer>
        {error && <p role="alert">{error}</p>}
        <button className="plain" type="button" onClick={close} disabled={busy}>
          Cancel
        </button>
        <button className="primary" type="submit" disabled={busy || conflict}>
          {busy ? 'Saving…' : original ? 'Save changes' : 'Save watch'}
        </button>
      </footer>
    </form>
  )
  return (
    <dialog
      ref={dialog}
      aria-labelledby="record-title"
      className="panel"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return
        const r = e.currentTarget.getBoundingClientRect()
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
          close()
      }}
    >
      <button
        className="icon close"
        onClick={close}
        aria-label={original ? 'Back to watch' : 'Close'}
        disabled={busy}
      >
        {original ? <ArrowLeft /> : <X />}
      </button>
      {form}
    </dialog>
  )
}
