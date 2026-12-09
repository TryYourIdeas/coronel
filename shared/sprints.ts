export const SPRINT_DURATIONS = ['one_day', 'one_week', 'two_weeks', 'three_weeks', 'one_month'] as const

export type SprintDuration = (typeof SPRINT_DURATIONS)[number]

const DURATION_LABELS: Record<SprintDuration, string> = {
  one_day: 'One day',
  one_week: 'One week',
  two_weeks: 'Two weeks',
  three_weeks: 'Three weeks',
  one_month: 'One month',
}

const DURATION_DAYS: Record<Exclude<SprintDuration, 'one_month'>, number> = {
  one_day: 1,
  one_week: 7,
  two_weeks: 14,
  three_weeks: 21,
}

export function durationLabel(duration: string): string {
  return DURATION_LABELS[duration as SprintDuration] ?? duration
}

export function sprintDateRange(startDate: string, endDate: string): string {
  return `${startDate} → ${endDate}`
}

// The end date is the last open day; a sprint is closed from the next day on.
export function sprintHasEnded(endDate: string, today: string): boolean {
  return endDate < today
}

export function isValidSprintDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

// Inclusive end date: start + duration − 1 day. 'one_month' adds one calendar
// month clamped to the target month's last day (Jan 30/31 → Feb 28), then
// subtracts the day, so a sprint never spills past the calendar month.
export function deriveEndDate(startDate: string, duration: SprintDuration): string {
  const date = new Date(`${startDate}T00:00:00Z`)
  if (duration === 'one_month') {
    const day = date.getUTCDate()
    date.setUTCDate(1)
    date.setUTCMonth(date.getUTCMonth() + 1)
    const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()
    date.setUTCDate(Math.min(day, lastDay))
  }
  else {
    date.setUTCDate(date.getUTCDate() + DURATION_DAYS[duration])
  }
  date.setUTCDate(date.getUTCDate() - 1)
  return date.toISOString().slice(0, 10)
}
