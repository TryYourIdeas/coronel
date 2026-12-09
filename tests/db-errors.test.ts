import { describe, expect, it } from 'vitest'
import { mapDbError } from '../server/db/errors'

function pgError(code: string, extra: Record<string, unknown> = {}) {
  return Object.assign(new Error('database error'), { code, ...extra })
}

function statusOf(fn: () => void): number | undefined {
  try {
    fn()
    return undefined
  }
  catch (err: any) {
    return err?.statusCode
  }
}

describe('mapDbError', () => {
  it('maps the active-sprint unique violation to 409', () => {
    expect(statusOf(() => mapDbError(pgError('23505', { constraint: 'uq_sprints_active' })))).toBe(409)
  })

  it('maps report version conflicts to 409', () => {
    expect(statusOf(() => mapDbError(pgError('23505', { constraint: 'uq_report_versions_version' })))).toBe(409)
  })

  it('maps other unique violations to 409', () => {
    expect(statusOf(() => mapDbError(pgError('23505')))).toBe(409)
  })

  it('maps foreign-key and constraint failures to 400', () => {
    expect(statusOf(() => mapDbError(pgError('23503')))).toBe(400)
    expect(statusOf(() => mapDbError(pgError('23514')))).toBe(400)
    expect(statusOf(() => mapDbError(pgError('23502')))).toBe(400)
    expect(statusOf(() => mapDbError(pgError('22P02')))).toBe(400)
  })

  it('maps a missing schema to 503', () => {
    expect(statusOf(() => mapDbError(pgError('42P01')))).toBe(503)
  })

  it('unwraps driver errors nested under cause', () => {
    const wrapped = new Error('drizzle query failed', { cause: pgError('23503') })
    expect(statusOf(() => mapDbError(wrapped))).toBe(400)
  })

  it('passes h3 errors through and rethrows unknown errors', () => {
    const h3 = Object.assign(new Error('bad request'), { statusCode: 400 })
    expect(statusOf(() => mapDbError(h3))).toBe(400)

    const unknown = new Error('kaboom')
    expect(() => mapDbError(unknown)).toThrow('kaboom')
  })
})