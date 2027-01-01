import type { WatchInput } from './model.ts'

const materials = [
  'Stainless steel',
  'Yellow gold',
  'Rose gold',
  'White gold',
  'Platinum',
  'Silver',
  'Titanium',
  'Bronze',
  'Two-tone',
  'Gold-plated',
  'Gold-filled',
  'Ceramic',
]

export type ChoiceField = 'brand' | 'material' | 'seller'
export type Suggestions = Record<ChoiceField, Map<string, string>>

export function cleanChoice(value: string) {
  return value.trim().replace(/\s+/gu, ' ')
}

export function choiceKey(value: string) {
  return cleanChoice(value).normalize().toLowerCase()
}

// Derive options from saved watches in every section. Discarded drafts and
// deleted watches don't leave behind a separate copy of a seller's name.
export function suggestions(watches: Pick<WatchInput, ChoiceField>[]): Suggestions {
  function options(field: ChoiceField, defaults: string[] = []) {
    const names = new Map<string, string>()
    for (const value of [...defaults, ...watches.map((w) => w[field])]) {
      const key = choiceKey(value)
      if (key && !names.has(key)) names.set(key, cleanChoice(value))
    }
    return names
  }
  return { brand: options('brand'), material: options('material', materials), seller: options('seller') }
}
