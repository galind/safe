// Parse the digits directly so decimal fractions never go through floating-point multiplication.
export function euroCents(text: string): number | null {
  const value = text.trim()
  const grouped = /^[1-9]\d{0,2}(?:\.\d{3})+(?:,\d{1,2})?$/.test(value)
  const match = /^(\d+)(?:[,.](\d{1,2}))?$/.exec(grouped ? value.replaceAll('.', '') : value)
  if (!match) return null
  const cents = Number(match[1] + (match[2] ?? '').padEnd(2, '0'))
  return Number.isSafeInteger(cents) ? cents : null
}

const wholeEuros = new Intl.NumberFormat('de-DE')

export function euroAmount(cents: number | bigint) {
  const value = BigInt(cents)
  const amount = value < 0n ? -value : value
  return (
    (value < 0n ? '−' : '') +
    wholeEuros.format(amount / 100n) +
    ',' +
    String(amount % 100n).padStart(2, '0')
  )
}
