const DAY_MS = 86_400_000
const DAYS_WITHOUT_YEAR = 300
const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const dayAndYear = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})

function daysBefore(now: Date, date: Date): number {
  return Math.floor(now.getTime() / DAY_MS) - Math.floor(date.getTime() / DAY_MS)
}

function dayOf(date: Date, now: Date): string {
  return (daysBefore(now, date) < DAYS_WITHOUT_YEAR ? day : dayAndYear).format(date)
}

export function timeOf(iso: string): string {
  return `${time.format(new Date(iso))} UTC`
}

export function whenOf(iso: string, now = new Date()): string {
  const date = new Date(iso)
  const days = daysBefore(now, date)

  if (days <= 0) {
    return timeOf(iso)
  }

  if (days === 1) {
    return 'yesterday'
  }

  return days < 7 ? `${days} days ago` : dayOf(date, now)
}

export function momentOf(iso: string, now = new Date()): string {
  const date = new Date(iso)
  const days = daysBefore(now, date)
  const name = days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : dayOf(date, now)

  return `${name}, ${timeOf(iso)}`
}

export function sizeOf(bytes: number): string {
  const units = ['bytes', 'KB', 'MB', 'GB']
  const step = Math.min(units.length - 1, Math.floor(Math.log10(Math.max(bytes, 1)) / 3))
  const amount = bytes / 1000 ** step

  return `${amount.toLocaleString('en-GB', { maximumFractionDigits: amount < 10 ? 1 : 0 })} ${units[step]}`
}

export function editedOf(iso: string, now = new Date()): string {
  const date = new Date(iso)
  const isToday = daysBefore(now, date) <= 0
  const name = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    year: daysBefore(now, date) < DAYS_WITHOUT_YEAR ? undefined : 'numeric',
    timeZone: 'UTC',
  }).format(date)

  return isToday ? timeOf(iso) : `${name}, ${timeOf(iso)}`
}
