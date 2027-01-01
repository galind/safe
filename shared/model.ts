export const sections = {
  collection: 'Collection',
  wishlist: 'Wishlist',
  archive: 'Archive',
} as const
export type Section = keyof typeof sections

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
export type WatchInput = Record<Field, string> & { status: Section }
export function blankWatch(status: Section = 'collection'): WatchInput {
  return { ...Object.fromEntries(Object.keys(fields).map((k) => [k, ''])), status } as WatchInput
}
export interface Watch extends WatchInput {
  id: string
  revision: number
  createdAt: string
  updatedAt: string
  photos: string[]
}
