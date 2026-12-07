import { describe, expect, it } from 'vitest'
import { DESCRIPTION_MAX_LENGTH, validateDescription } from '../shared/validation'

describe('DESCRIPTION_MAX_LENGTH', () => {
  it('leaves room for a long specification but bounds the stored text', () => {
    expect(DESCRIPTION_MAX_LENGTH).toBeGreaterThan(1000)
  })
})

describe('validateDescription', () => {
  it('accepts an omitted description', () => {
    expect(validateDescription(undefined)).toBeNull()
    expect(validateDescription(null)).toBeNull()
  })

  it('accepts an empty and an ordinary description', () => {
    expect(validateDescription('')).toBeNull()
    expect(validateDescription('Scope of the epic and its acceptance criteria.')).toBeNull()
  })

  it('accepts a description of exactly the maximum length', () => {
    expect(validateDescription('a'.repeat(DESCRIPTION_MAX_LENGTH))).toBeNull()
  })

  it('rejects a longer description and names both the limit and the actual length', () => {
    const message = validateDescription('a'.repeat(DESCRIPTION_MAX_LENGTH + 1))
    expect(message).not.toBeNull()
    expect(message).toContain(String(DESCRIPTION_MAX_LENGTH))
    expect(message).toContain(String(DESCRIPTION_MAX_LENGTH + 1))
  })

  it('rejects a description that is not text', () => {
    expect(validateDescription(42)).not.toBeNull()
    expect(validateDescription({ text: 'x' })).not.toBeNull()
  })
})
