import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { choiceKey, cleanChoice, type ChoiceField } from '../shared/choices.ts'
import { fields, limits } from '../shared/model.ts'

type Props = {
  field: ChoiceField
  choices: Map<string, string>
  value: string
  change: (value: string) => void
  showRequired?: boolean
}

export function ChoiceInput({ field, choices, value, change, showRequired }: Props) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const [mode, show] = useState<'all' | 'filter' | null>(null)
  const [active, highlight] = useState(-1)
  const query = choiceKey(value)
  const names = useMemo(() => [...choices.values()].sort((a, b) => a.localeCompare(b)), [choices])
  const options = names.filter((name) => mode !== 'filter' || choiceKey(name).includes(query))
  const custom = query && !choices.has(query) ? cleanChoice(value) : ''
  if (custom) options.push(custom)
  const open = !!mode && options.length > 0

  // Keep the list inside the scrollable editor, clear of its sticky footer.
  useLayoutEffect(() => {
    if (!open) return
    const el = input.current!
    const dialog = el.closest('dialog')
    const bounds = el.closest('.choice')!.getBoundingClientRect()
    const above = bounds.top - (dialog?.getBoundingClientRect().top ?? 0)
    const below =
      (dialog?.querySelector('footer')?.getBoundingClientRect().top ?? innerHeight) - bounds.bottom
    const up = below < 220 && above > below
    list.current!.classList.toggle('above', up)
    list.current!.style.maxHeight = Math.max(48, Math.min(216, (up ? above : below) - 8)) + 'px'
  }, [open])

  useLayoutEffect(() => {
    if (active >= 0) list.current?.children[active]?.scrollIntoView({ block: 'nearest' })
  }, [active])

  function close() {
    show(null)
    highlight(-1)
  }

  function choose(name: string) {
    change(name)
    close()
  }

  return (
    <div className={'choice' + (field !== 'brand' ? ' span' : '')}>
      <label htmlFor={id}>
        {fields[field]}
        {showRequired && ' *'}
      </label>
      <div className="select-wrap">
        <input
          id={id}
          ref={input}
          name={field}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? id + '-list' : undefined}
          aria-activedescendant={open && active >= 0 ? id + '-' + active : undefined}
          value={value}
          maxLength={limits.shortText}
          required={field === 'brand'}
          pattern={field === 'brand' ? '.*\\S.*' : undefined}
          onClick={() => {
            highlight(-1)
            show(mode === 'all' ? null : 'all')
          }}
          onBlur={close}
          onChange={(e) => {
            change(e.target.value)
            highlight(-1)
            show('filter')
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              if (!open) show('all')
              const last = options.length - 1
              if (last < 0) return
              if (e.key === 'ArrowDown') highlight(active === last ? 0 : active + 1)
              else highlight(active <= 0 ? last : active - 1)
            } else if (open && e.key === 'Enter' && (active >= 0 || query)) {
              e.preventDefault()
              choose(options[active] ?? choices.get(query) ?? custom)
            } else if (open && e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              close()
            }
          }}
        />
        {choices.size > 0 && <ChevronDown />}
      </div>
      {open && (
        <ul ref={list} id={id + '-list'} role="listbox" aria-label="Suggestions">
          {options.map((name, i) => (
            <li
              key={name}
              id={id + '-' + i}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(name)}
            >
              {name === custom ? '+ Add “' + name + '”' : name}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
