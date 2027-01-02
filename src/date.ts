// Date inputs contain local calendar days. UTC midnight may fall on a different day.
export function today() {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

export const months = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]

export function displayDate(day: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
  if (!match || !months[Number(match[2]) - 1]) return day
  return Number(match[3]) + ' ' + months[Number(match[2]) - 1] + ' ' + match[1]
}
