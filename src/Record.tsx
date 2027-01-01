import { useState } from 'react'
import { ChevronDown, Pencil, Trash2 } from 'lucide-react'
import {
  blankWatch,
  fields,
  sections,
  type Field,
  type Watch,
  type WatchInput,
  type Section,
} from '../shared/model.ts'
import { PhotoPicker, Preview, checkFiles } from './Photos.tsx'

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

export function asInput(w: Watch): WatchInput {
  const values = blankWatch(w.status)
  for (const key of Object.keys(fields) as Field[]) values[key] = w[key]
  return values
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
      <p className="eyebrow">{watch.brand}</p>
      <h1 id="record-title">{watch.model}</h1>
      {(watch.reference || watch.year) && (
        <p className="ref">
          {[watch.reference && 'Ref. ' + watch.reference, watch.year].filter(Boolean).join('  ·  ')}
        </p>
      )}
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

type EditorProps = {
  original?: Watch
  section: Section
  busy: boolean
  error: string
  conflict: boolean
  save: (values: WatchInput, files: File[]) => void
  cancel: () => void
  dirty: () => void
}

export function Editor({ original, section, busy, error, conflict, save, cancel, dirty }: EditorProps) {
  const [values, set] = useState(() => (original ? asInput(original) : blankWatch(section)))
  const [files, queue] = useState<File[]>([])
  const [warning, warn] = useState('')
  const count = (original?.photos.length || 0) + files.length
  function input(k: Field) {
    const choices = options[k]
    const long = k === 'provenance' || k === 'notes'
    const props = {
      name: k,
      value: values[k],
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
        dirty()
        set({ ...values, [k]: e.target.value })
      },
    }
    const required = k === 'brand' || k === 'model'
    return (
      <label key={k} className={long ? 'span' : ''}>
        {fields[k]}
        {required ? ' *' : ''}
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
          <textarea {...props} rows={4} maxLength={10000} />
        ) : (
          <input
            {...props}
            type={k === 'acquired' ? 'date' : 'text'}
            maxLength={200}
            required={required}
            pattern={required ? '.*\\S.*' : undefined}
            title={required ? 'Enter at least one non-space character' : undefined}
          />
        )}
      </label>
    )
  }
  return (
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
          {input('brand')}
          {input('model')}
          {input('reference')}
          {input('year')}
          <label className="span">
            Section
            <SectionPicker
              value={values.status}
              choose={(status) => {
                dirty()
                set({ ...values, status })
              }}
            />
          </label>
        </div>
        <div className="choose-photos">
          <PhotoPicker
            count={count}
            choose={(added) => {
              const reason = checkFiles(added, count)
              warn(reason)
              if (!reason) {
                dirty()
                queue([...files, ...added])
              }
            }}
          />
          <span>{count ? count + ' of 12 photos' : 'JPEG, PNG or WebP · 20 MB each'}</span>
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
        <button className="plain" type="button" onClick={cancel} disabled={busy}>
          Cancel
        </button>
        <button className="primary" type="submit" disabled={busy || conflict}>
          {busy ? 'Saving…' : original ? 'Save changes' : 'Save watch'}
        </button>
      </footer>
    </form>
  )
}
