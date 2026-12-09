import { describe, expect, it } from 'vitest'
import { DESCRIPTION_MAX_LENGTH, validateDescription, validateRepositoryUrl } from '../shared/validation'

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

describe('validateRepositoryUrl', () => {
  it('accepts empty values and valid http(s) URLs', () => {
    expect(validateRepositoryUrl(undefined)).toBeNull()
    expect(validateRepositoryUrl(null)).toBeNull()
    expect(validateRepositoryUrl('')).toBeNull()
    expect(validateRepositoryUrl('https://github.com/TryYourIdeas/coronel')).toBeNull()
    expect(validateRepositoryUrl('http://example.com/repo')).toBeNull()
  })

  it('rejects malformed, non-http and non-text values with a clear message', () => {
    expect(validateRepositoryUrl('not a url')).toContain('valid URL')
    expect(validateRepositoryUrl('ftp://example.com/repo')).toContain('http')
    expect(validateRepositoryUrl(42)).toContain('text')
  })
})
