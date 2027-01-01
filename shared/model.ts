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
  // Leave room for both old text areas and any retired specifications.
  longText: 24_000,
} as const

export const fields = {
  brand: 'Brand',
  model: 'Model',
  reference: 'Reference',
  year: 'Production year',
  material: 'Case material',
  diameter: 'Diameter (mm)',
  lugWidth: 'Lug width (mm)',
  acquired: 'Purchase date',
  priceCents: 'Purchase price',
  seller: 'Seller',
  condition: 'Condition at purchase',
  serial: 'Serial number',
  box: 'Box',
  papers: 'Papers',
  notes: 'Notes',
} as const
export type Field = keyof typeof fields
export const fieldKeys = Object.keys(fields) as Field[]
type NumericField = 'priceCents' | 'diameter' | 'lugWidth'
export type WatchInput = Record<Exclude<Field, NumericField>, string> &
  Record<NumericField, number | null> & { status: Section }
export function blankWatch(status: Section = 'collection'): WatchInput {
  return {
    brand: '',
    model: '',
    reference: '',
    year: '',
    material: '',
    diameter: null,
    lugWidth: null,
    acquired: '',
    priceCents: null,
    seller: '',
    condition: '',
    serial: '',
    box: '',
    papers: '',
    notes: '',
    status,
  }
}
export interface Watch extends WatchInput {
  id: string
  revision: number
  createdAt: string
  updatedAt: string
  photos: string[]
}

export const fixedChoices = {
  condition: ['Unworn', 'Like new', 'Excellent', 'Very good', 'Good', 'Fair', 'Poor'],
  box: ['Original', 'Replacement', 'No'],
  papers: ['Original', 'Replacement', 'No'],
}
