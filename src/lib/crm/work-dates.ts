function wallTimeParts(value: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit',
    minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(value)
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`
}

export function localDueTime(value: string | Date, timezone: string) {
  return wallTimeParts(new Date(value), timezone)
}

export function dueInstant(wallTime: string, timezone: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(wallTime)) throw new Error('Choose a date and time.')
  const target = Date.parse(wallTime + 'Z')
  if (!Number.isFinite(target)) throw new Error('Choose a valid date and time.')
  const matches = new Set<number>()
  // Sample offsets on both sides of a transition so repeated and missing
  // clock times do not silently shift to a different appointment.
  for (const hours of [-36, 0, 36]) {
    const sample = target + hours * 3_600_000
    const local = Date.parse(localDueTime(new Date(sample), timezone) + 'Z')
    const instant = target - (local - sample)
    if (localDueTime(new Date(instant), timezone) === wallTime) matches.add(instant)
  }
  if (!matches.size) throw new Error('This time does not exist in the selected timezone. Choose another time.')
  if (matches.size > 1) throw new Error('This time occurs twice in the selected timezone. Choose another time.')
  return new Date([...matches][0]).toISOString()
}

export function quickDueDate(timezone: string, days: 0 | 1 | 3, now = Date.now()) {
  if (!days) return localDueTime(new Date(now + 3_600_000), timezone)
  const local = localDueTime(new Date(now), timezone).slice(0, 10)
  const date = new Date(local + 'T09:00:00Z')
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 16)
}
