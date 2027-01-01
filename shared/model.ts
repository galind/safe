export const sections = {
  collection: 'Collection',
  wishlist: 'Wishlist',
  archive: 'Archive',
} as const
export type Section = keyof typeof sections
export const sectionKeys = Object.keys(sections) as Section[]

export const photoTypes = ['image/jpeg', 'image/png', 'image/webp']
const photoMiB = 20
export const limits = {
  photos: 12,
  photoBytes: photoMiB * 1024 * 1024,
  photoSize: `${photoMiB} MiB`,
  shortText: 200,
  longText: 10_000,
} as const

export const fields = {
  brand: 'Brand',
  model: 'Model',
  reference: 'Reference',
  serial: 'Serial number',
  year: 'Production year',
  material: 'Case material',
  diameter: 'Diameter (mm)',
  thickness: 'Thickness (mm)',
  lugToLug: 'Lug to lug (mm)',
  lugWidth: 'Lug width (mm)',
  waterResistance: 'Water resistance',
  calibre: 'Calibre',
  movement: 'Movement type',
  frequency: 'Frequency',
  powerReserve: 'Power reserve',
  dial: 'Dial',
  hands: 'Hands',
  crystal: 'Crystal',
  strap: 'Strap or bracelet',
  acquired: 'Purchase date',
  price: 'Price and currency',
  seller: 'Seller',
  condition: 'Condition',
  box: 'Box',
  papers: 'Papers',
  provenance: 'Provenance',
  notes: 'Notes',
} as const
export type Field = keyof typeof fields
export const fieldKeys = Object.keys(fields) as Field[]
export type WatchInput = Record<Field, string> & { status: Section }
export function blankWatch(status: Section = 'collection'): WatchInput {
  return { ...Object.fromEntries(fieldKeys.map((k) => [k, ''])), status } as WatchInput
}
export interface Watch extends WatchInput {
  id: string
  revision: number
  createdAt: string
  updatedAt: string
  photos: string[]
}
