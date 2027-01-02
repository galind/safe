import { blankWatch, fieldKeys, type Section } from '../shared/model.ts'
import { euroCents } from '../shared/price.ts'

const retired = {
  provenance: 'Provenance',
  thickness: 'Thickness (mm)',
  lugToLug: 'Lug to lug (mm)',
  waterResistance: 'Water resistance',
  calibre: 'Calibre',
  movement: 'Movement type',
  frequency: 'Frequency',
  powerReserve: 'Power reserve',
  dial: 'Dial',
  hands: 'Hands',
  crystal: 'Crystal',
  strap: 'Strap or bracelet',
}

function oldPrice(text: string) {
  const match = /^(?:(?:EUR|€)\s*(.+)|(.+?)\s*(?:EUR|€))$/i.exec(text.trim())
  if (!match) return null
  const amount = match[1] ?? match[2]
  // Also recognize explicitly grouped amounts such as "EUR 1,250.50".
  if (/^[1-9]\d{0,2}(?:,\d{3})+\.\d{1,2}$/.test(amount)) return euroCents(amount.replaceAll(',', ''))
  return euroCents(amount)
}

export function upgradeWatch(old: Record<string, string> & { status: Section }) {
  const watch = blankWatch(old.status)
  for (const key of fieldKeys) {
    if (key !== 'priceCents' && key !== 'salePriceCents' && key !== 'diameter' && key !== 'lugWidth')
      watch[key] = old[key] ?? ''
  }
  const notes = [watch.notes]
  function measurement(value: string, label: string) {
    if (!value) return null
    const digits = /^(\d+(?:[.,]\d+)?)\s*(?:mm)?$/i.exec(value.trim())?.[1]
    const number = Number(digits?.replace(',', '.'))
    if (Number.isFinite(number) && number > 0) return number
    notes.push(label + ': ' + value)
    return null
  }
  watch.diameter = measurement(old.diameter, 'Diameter')
  watch.lugWidth = measurement(old.lugWidth, 'Lug width')
  if (old.price) {
    watch.priceCents = oldPrice(old.price)
    if (watch.priceCents === null) notes.push('Original purchase price: ' + old.price)
  }
  for (const [key, label] of Object.entries(retired)) {
    if (old[key]) notes.push(label + ': ' + old[key])
  }
  watch.notes = notes.filter(Boolean).join('\n\n')
  return watch
}
