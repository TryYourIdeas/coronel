import { describe, expect, it } from 'vitest'
import { describeError } from '../scripts/describe-error.ts'

describe('describeError', () => {
  it('prints the message of the error and of each cause, with codes', () => {
    const cause = Object.assign(new Error('permission denied for database coronel'), { code: '42501' })
    expect(describeError(new Error('Failed query: CREATE SCHEMA', { cause })))
      .toBe('Failed query: CREATE SCHEMA\nCaused by: permission denied for database coronel (42501)')
  })

  it('prints each error of an AggregateError without a message', () => {
    const refused = (address: string) => new Error(`connect ECONNREFUSED ${address}`)
    const cause = Object.assign(new AggregateError([refused('::1:5499'), refused('127.0.0.1:5499')]), { code: 'ECONNREFUSED' })
    expect(describeError(new Error('Failed query', { cause })))
      .toBe('Failed query\nCaused by: AggregateError (ECONNREFUSED): connect ECONNREFUSED ::1:5499; connect ECONNREFUSED 127.0.0.1:5499')
  })

  it('accepts a value that is not an Error', () => {
    expect(describeError('boom')).toBe('boom')
  })

  it('stops when the causes make a loop', () => {
    const error = new Error('loop')
    error.cause = error
    expect(describeError(error)).toBe('loop')
  })
})
