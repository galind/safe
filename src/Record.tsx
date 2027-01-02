import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, Pencil, Trash2, X } from 'lucide-react'
import {
  blankWatch,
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
import { displayDate, today } from './date.ts'
import { PhotoPicker, Preview } from './Photos.tsx'

const saleFields: Field[] = ['sold', 'salePriceCents', 'soldVia']
const groups: [string, Field[]][] = [
  ['Specifications', ['material', 'diameter', 'lugWidth', 'serial']],
  ['Purchase', ['acquired', 'priceCents', 'seller', 'condition']],
  ['Sale', saleFields],
  ['Box and papers', ['box', 'papers']],
  ['Notes', ['notes']],
]

function display(watch: Watch, field: Field) {
  if (field === 'priceCents' || field === 'salePriceCents') {
    const cents = watch[field]
    return cents === null ? '' : euroAmount(cents) + ' €'
  }
  if (field === 'diameter' || field === 'lugWidth') return watch[field] + ' mm'
  if (field === 'sold' || field === 'acquired') return displayDate(watch[field])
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
        aria-label="Move watch to"
        value=""
        onChange={(e) => choose(e.target.value as Section)}
        disabled={disabled}
      >
        <option value="" disabled>
          Move to…
        </option>
        {Object.entries(sections)
          .filter(([v]) => v !== value)
          .map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
      </select>
      <ChevronDown />
    </div>
  )
}

export function WatchLabel({ watch, detail = false }: { watch: Watch; detail?: boolean }) {
  return (
    <div className="identity">
      <span className="maker">{watch.brand}</span>
      {detail ? <h1 id="record-title">{watch.model}</h1> : <strong>{watch.model}</strong>}
      {(watch.year || watch.reference) && (
        <span className="stamp">
          {watch.year}
          {watch.year && watch.reference && ' · '}
          {watch.reference && 'Ref. ' + watch.reference}
        </span>
      )}
    </div>
  )
}

export function Details({
  watch,
  prices,
  busy,
  edit,
  remove,
  move,
}: {
  watch: Watch
  prices: boolean
  busy: boolean
  edit: () => void
  remove: () => void
  move: (s: Section) => void
}) {
  return (
    <div className="description">
      <WatchLabel watch={watch} detail />
      <div className="record-actions">
        <button className="outline small" onClick={edit} disabled={busy}>
          <Pencil />
          Edit watch
        </button>
        <SectionPicker value={watch.status} choose={move} disabled={busy} />
      </div>
      {groups.map(([group, keys]) => {
        const present = keys.filter((k) => {
          if (!prices && (k === 'priceCents' || k === 'salePriceCents')) return false
          return watch[k] !== null && watch[k] !== ''
        })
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

function formValues(input: WatchInput) {
  return {
    ...input,
    priceCents: input.priceCents === null ? '' : euroAmount(input.priceCents),
    salePriceCents: input.salePriceCents === null ? '' : euroAmount(input.salePriceCents),
    diameter: input.diameter?.toString() ?? '',
    lugWidth: input.lugWidth?.toString() ?? '',
  }
}

type EditorProps = {
  suggestions: Suggestions
  original?: Watch
  section: Section
  archiving: boolean
  busy: boolean
  error: string
  conflict: boolean
  setDirty: (dirty: boolean) => void
  save: (values: WatchInput, files: File[], token?: string) => void
  cancel: () => void
}

// Keep one save key for the lifetime of a new watch form, including any retries.
function saveKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')
}

export function Editor({
  original,
  section,
  archiving,
  suggestions,
  busy,
  error,
  conflict,
  setDirty,
  save,
  cancel,
}: EditorProps) {
  const initial = formValues(original ?? blankWatch(section))
  const moving = archiving && section !== 'archive'
  const title = archiving
    ? moving
      ? 'Move ' + original?.model + ' to Archive?'
      : 'Edit sale'
    : original
      ? 'Edit watch'
      : 'Add watch'
  const [token] = useState(() => (original ? undefined : saveKey()))
  const [values, set] = useState(initial)
  const [files, queue] = useState<File[]>([])
  const [warning, warn] = useState('')
  const count = (original?.photos.length || 0) + files.length
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    el.querySelector<HTMLInputElement>(archiving ? 'input[name=sold]' : 'input[name=brand]')?.focus()
    return () => el.close()
  }, [archiving])
  const changed = files.length > 0 || fieldKeys.some((key) => values[key] !== initial[key])
  useLayoutEffect(() => {
    setDirty(changed)
    return () => setDirty(false)
  }, [changed, setDirty])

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
    if (k === 'model')
      return (
        <input
          {...props}
          required
          maxLength={limits.shortText}
          pattern=".*\S.*"
          title="Enter at least one non-space character"
        />
      )
    if (k === 'notes') return <textarea {...props} rows={4} maxLength={limits.longText} />
    if (k === 'priceCents' || k === 'salePriceCents') {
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
    if (k === 'sold')
      return <input {...props} type="date" min={values.acquired || undefined} max={today()} />
    if (k === 'acquired') return <input {...props} type="date" />
    return (
      <input
        {...props}
        maxLength={limits.shortText}
        placeholder={k === 'soldVia' ? 'Platform, shop or place' : undefined}
      />
    )
  }

  function input(k: Field) {
    if (k === 'brand' || k === 'material' || k === 'seller') {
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
      <label key={k} className={k === 'notes' || k === 'soldVia' ? 'span' : ''}>
        {fields[k]}
        {k === 'model' && ' *'}
        {control(k)}
      </label>
    )
  }
  const sale = (
    <>
      <p className="sale-hint">
        {moving ? 'You can add a sale date and price later.' : 'Leave any unknown sale details blank.'}
      </p>
      <div className="inputs">
        {saleFields.map(input)}
        {values.sold && values.sold < values.acquired && (
          <p className="span" role="alert">
            Sale date cannot be before purchase date.
          </p>
        )}
        {values.sold > today() && (
          <p className="span" role="alert">
            Sale date cannot be in the future.
          </p>
        )}
      </div>
    </>
  )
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
            status: archiving ? 'archive' : section,
            priceCents: euroCents(values.priceCents),
            salePriceCents: euroCents(values.salePriceCents),
            diameter: values.diameter ? Number(values.diameter) : null,
            lugWidth: values.lugWidth ? Number(values.lugWidth) : null,
          },
          files,
          token,
        )
      }}
    >
      <h1 id="editor-title">{title}</h1>
      <fieldset disabled={busy}>
        {archiving ? (
          <>
            <p className="sale-watch">
              {values.brand} {values.model}
              {values.acquired && <span>Bought {displayDate(values.acquired)}</span>}
            </p>
            {sale}
          </>
        ) : (
          <>
            <div className="inputs">
              {input('brand')}
              {input('model')}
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
            {groups.map(([group, keys]) => {
              if (keys === saleFields && section !== 'archive') return null
              return (
                <details key={group} open={keys === saleFields || undefined}>
                  <summary>
                    {group}
                    <ChevronDown />
                  </summary>
                  {keys === saleFields ? sale : <div className="inputs">{keys.map(input)}</div>}
                </details>
              )
            })}
          </>
        )}
      </fieldset>
      <footer>
        {error && <p role="alert">{error}</p>}
        <button className="plain" type="button" onClick={cancel} disabled={busy}>
          Cancel
        </button>
        <button className="primary" type="submit" disabled={busy || conflict}>
          {busy ? 'Saving…' : moving ? 'Archive watch' : original ? 'Save changes' : 'Save watch'}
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
        cancel()
      }}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return
        const r = e.currentTarget.getBoundingClientRect()
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
          cancel()
      }}
    >
      <button
        className="icon close"
        onClick={cancel}
        aria-label={original ? 'Back to watch' : 'Close'}
        disabled={busy}
      >
        <X />
      </button>
      {form}
    </dialog>
  )
}
