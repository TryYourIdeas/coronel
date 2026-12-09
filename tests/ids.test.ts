import { describe, expect, it } from 'vitest'
import { isUuid } from '../shared/ids'

describe('isUuid', () => {
  it('accepts canonical UUIDs', () => {
    expect(isUuid('c76f2b64-9dc2-432d-8209-1608fc067dac')).toBe(true)
    expect(isUuid('00000000-0000-4000-8000-000000000000')).toBe(true)
  })

  it('accepts uppercase UUIDs', () => {
    expect(isUuid('C76F2B64-9DC2-432D-8209-1608FC067DAC')).toBe(true)
  })

  it('rejects non-UUID values', () => {
    expect(isUuid('p1')).toBe(false)
    expect(isUuid('')).toBe(false)
    expect(isUuid('not-a-uuid')).toBe(false)
    expect(isUuid('c76f2b64-9dc2-432d-8209-1608fc067da')).toBe(false)
    expect(isUuid(null)).toBe(false)
    expect(isUuid(undefined)).toBe(false)
    expect(isUuid(42)).toBe(false)
  })
})