import { describe, expect, it } from 'vitest'
import { SPRINT_DURATIONS, deriveEndDate, durationLabel, isValidSprintDate, sprintDateRange, sprintHasEnded } from '../shared/sprints'

describe('isValidSprintDate', () => {
  it('accepts YYYY-MM-DD calendar dates', () => {
    expect(isValidSprintDate('2026-03-01')).toBe(true)
    expect(isValidSprintDate('2024-02-29')).toBe(true) // leap year
  })

  it('rejects malformed or impossible dates', () => {
    expect(isValidSprintDate('')).toBe(false)
    expect(isValidSprintDate('March 1st')).toBe(false)
    expect(isValidSprintDate('2026-3-1')).toBe(false)
    expect(isValidSprintDate('2026-13-01')).toBe(false)
    expect(isValidSprintDate('2026-02-30')).toBe(false)
    expect(isValidSprintDate('2023-02-29')).toBe(false) // not a leap year
  })
})

describe('deriveEndDate', () => {
  it('covers every duration with inclusive end dates', () => {
    expect(deriveEndDate('2026-03-01', 'one_day')).toBe('2026-03-01')
    expect(deriveEndDate('2026-03-01', 'one_week')).toBe('2026-03-07')
    expect(deriveEndDate('2026-03-01', 'two_weeks')).toBe('2026-03-14')
    expect(deriveEndDate('2026-03-01', 'three_weeks')).toBe('2026-03-21')
    expect(deriveEndDate('2026-03-01', 'one_month')).toBe('2026-03-31')
  })

  it('clamps one_month at end-of-month starts', () => {
    // 31 Jan + 1 month would overflow into March; clamp to 28 Feb, then -1 day.
    expect(deriveEndDate('2026-01-31', 'one_month')).toBe('2026-02-27')
    expect(deriveEndDate('2026-01-30', 'one_month')).toBe('2026-02-27')
    expect(deriveEndDate('2024-01-31', 'one_month')).toBe('2024-02-28') // leap year
  })

  it('crosses year boundaries', () => {
    expect(deriveEndDate('2026-12-30', 'one_week')).toBe('2027-01-05')
    expect(deriveEndDate('2026-12-15', 'one_month')).toBe('2027-01-14')
  })

  it('has a label for every duration', () => {
    for (const duration of SPRINT_DURATIONS) {
      expect(durationLabel(duration)).toBeTruthy()
      expect(durationLabel(duration)).not.toBe(duration)
    }
  })
})

describe('sprintDateRange', () => {
  it('renders the inclusive window as start → end', () => {
    expect(sprintDateRange('2026-12-05', '2026-12-11')).toBe('2026-12-05 → 2026-12-11')
  })

  it('keeps both dates for a single-day sprint', () => {
    expect(sprintDateRange('2026-12-04', '2026-12-04')).toBe('2026-12-04 → 2026-12-04')
  })
})

describe('sprintHasEnded', () => {
  it('treats the end date as the last open day', () => {
    expect(sprintHasEnded('2026-12-08', '2026-12-09')).toBe(true)
    expect(sprintHasEnded('2026-12-09', '2026-12-09')).toBe(false)
    expect(sprintHasEnded('2026-12-10', '2026-12-09')).toBe(false)
  })
})
