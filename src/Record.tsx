import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ChevronDown, Pencil, Plus, Trash2, X } from 'lucide-react'
import {
  fixedChoices,
  fieldKeys,
  fields,
  limits,
  sections,
  type Field,
  type Watch,
  type WatchInput,
  type Section,
} from '../shared/model.ts'
import type { Suggestions } from '../shared/choices.ts'
import { euroAmount, euroCents } from '../shared/price.ts'
import { ChoiceInput } from './ChoiceInput.tsx'
import { PhotoPicker, Preview } from './Photos.tsx'

const groups: [string, Field[]][] = [
  ['Specifications', ['material', 'diameter', 'lugWidth']],
  ['Ownership', ['acquired', 'priceCents', 'seller', 'serial', 'condition', 'box', 'papers']],
  ['Notes', ['notes']],
]

function display(watch: Watch, field: Field) {
  if (field === 'priceCents' && watch.priceCents !== null) return euroAmount(watch.priceCents) + ' €'
  if (field === 'diameter' || field === 'lugWidth') return watch[field] + ' mm'
  return watch[field]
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
        const present = keys.filter((k) => watch[k] !== null && watch[k] !== '')
        if (!present.length) return null
        return (
          <section className="facts" key={group}>
            <h2>{group}</h2>
            <dl>
              {present.map((k) => (
                <div key={k} className={k === 'notes' ? 'long' : undefined}>
                  <dt className={k === 'notes' ? 'sr-only' : undefined}>
                    {fields[k].replace(' (mm)', '')}
                  </dt>
                  <dd>{display(watch, k)}</dd>
                </div>
              ))}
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
  brands,
  change,
  showRequired = false,
}: {
  values: Pick<WatchInput, 'brand' | 'model'>
  brands: Suggestions['brand']
  change: (key: 'brand' | 'model', value: string) => void
  showRequired?: boolean
}) {
  return (
    <>
      <ChoiceInput
        field="brand"
        choices={brands}
        value={values.brand}
        change={(value) => change('brand', value)}
        showRequired={showRequired}
      />
      <label>
        {fields.model}
        {showRequired && ' *'}
        <input
          name="model"
          value={values.model}
          required
          maxLength={limits.shortText}
          pattern=".*\S.*"
          title="Enter at least one non-space character"
          onChange={(e) => change('model', e.target.value)}
        />
      </label>
    </>
  )
}

const firstTitles = {
  collection: 'Add your first watch',
  wishlist: 'Start your wishlist',
  archive: 'Add a watch to the archive',
}

export function FirstWatch({
  brands,
  values,
  change,
  busy,
  error,
  conflict,
  save,
  expand,
  reload,
}: {
  brands: Suggestions['brand']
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
          <IdentityFields
            values={values}
            brands={brands}
            change={(key, value) => change({ ...values, [key]: value })}
          />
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

function formValues(input: WatchInput) {
  return {
    ...input,
    priceCents: input.priceCents === null ? '' : euroAmount(input.priceCents),
    diameter: input.diameter?.toString() ?? '',
    lugWidth: input.lugWidth?.toString() ?? '',
  }
}

type EditorProps = {
  suggestions: Suggestions
  original?: Watch
  draft: WatchInput
  busy: boolean
  error: string
  conflict: boolean
  save: (values: WatchInput, files: File[]) => void
  cancel: () => void
}

export function Editor({
  original,
  draft,
  suggestions,
  busy,
  error,
  conflict,
  save,
  cancel,
}: EditorProps) {
  const initial = formValues(original ?? draft)
  const [values, set] = useState(initial)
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
    const changed = files.length > 0 || fieldKeys.some((key) => values[key] !== initial[key])
    if (!changed || window.confirm('Discard your changes?')) cancel()
  }

  function change(key: Field, value: string) {
    set((current) => ({ ...current, [key]: value }))
  }
  function control(k: Field) {
    const props = {
      name: k,
      value: values[k],
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
        change(k, e.target.value),
    }
    if (k === 'box' || k === 'papers' || k === 'condition') {
      const choices = fixedChoices[k]
      const saved = initial[k]
      return (
        <div className="select-wrap">
          <select {...props}>
            <option value="">Unknown</option>
            {choices.map((s) => (
              <option key={s}>{s}</option>
            ))}
            {saved && !choices.includes(saved) && <option>{saved}</option>}
          </select>
          <ChevronDown />
        </div>
      )
    }
    if (k === 'notes') return <textarea {...props} rows={4} maxLength={limits.longText} />
    if (k === 'priceCents') {
      return (
        <span className="price-input">
          <input
            {...props}
            inputMode="decimal"
            aria-description="Amount in euros"
            placeholder="0,00"
            onChange={(e) => {
              const amount = e.target.value
              e.target.setCustomValidity(
                amount && euroCents(amount) === null
                  ? 'Enter a euro amount with up to two decimal places, e.g. 9.500,00.'
                  : '',
              )
              change(k, amount)
            }}
            onBlur={() => {
              const cents = euroCents(values[k])
              if (cents !== null) change(k, euroAmount(cents))
            }}
          />
          <span aria-hidden="true">€</span>
        </span>
      )
    }
    if (k === 'diameter' || k === 'lugWidth') {
      return (
        <input
          {...props}
          type="number"
          step="any"
          min="0"
          inputMode="decimal"
          onChange={(e) => {
            e.target.setCustomValidity(
              e.target.valueAsNumber === 0 ? 'Enter a positive measurement.' : '',
            )
            change(k, e.target.value)
          }}
        />
      )
    }
    return <input {...props} type={k === 'acquired' ? 'date' : 'text'} maxLength={limits.shortText} />
  }

  function input(k: Field) {
    if (k === 'material' || k === 'seller') {
      return (
        <ChoiceInput
          key={k}
          field={k}
          choices={suggestions[k]}
          value={values[k]}
          change={(value) => change(k, value)}
        />
      )
    }
    return (
      <label key={k} className={k === 'notes' ? 'span' : ''}>
        {fields[k]}
        {control(k)}
      </label>
    )
  }
  const form = (
    <form
      className="editor"
      onInvalid={(e) => {
        if (e.target instanceof HTMLElement) e.target.closest('details')?.setAttribute('open', '')
      }}
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault()
        if (conflict || busy) return
        save(
          {
            ...values,
            priceCents: euroCents(values.priceCents),
            diameter: values.diameter ? Number(values.diameter) : null,
            lugWidth: values.lugWidth ? Number(values.lugWidth) : null,
          },
          files,
        )
      }}
    >
      <h1 id="editor-title">{original ? 'Edit watch' : 'Add watch'}</h1>
      <fieldset disabled={busy}>
        <div className="inputs">
          <IdentityFields values={values} brands={suggestions.brand} change={change} showRequired />
          {input('reference')}
          {input('year')}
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
      aria-labelledby="editor-title"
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
