import { describe, expect, it } from 'vitest'
import { parseAfm } from '../shared/afm'

const FULL = [
  '---',
  'spec_version: "0.4.0"',
  'name: "story-decomposer"',
  'description: "Breaks stories into tasks"',
  'version: "1.2.0"',
  'max_iterations: 7',
  'icon_url: "https://example.com/icon.png"',
  'model:',
  '  name: "small-model"',
  '---',
  '',
  '# Role',
  '',
  'You decompose stories.',
  '',
  '# Instructions',
  '',
  '- Do the work.',
].join('\n')

describe('parseAfm', () => {
  it('extracts metadata and body from full frontmatter', () => {
    const parsed = parseAfm(FULL, 'fallback')
    expect(parsed).not.toBeNull()
    expect(parsed!.meta).toEqual({
      name: 'story-decomposer',
      description: 'Breaks stories into tasks',
      version: '1.2.0',
      specVersion: '0.4.0',
      maxIterations: 7,
      model: 'small-model',
      iconUrl: 'https://example.com/icon.png',
    })
    expect(parsed!.body).toContain('# Role')
    expect(parsed!.body).not.toContain('spec_version')
  })

  it('falls back to the given name and the # Role paragraph', () => {
    const minimal = '---\nversion: "2.0.0"\n---\n\n# Role\n\nFallback role text.\n\n# Instructions\n\nx\n'
    const parsed = parseAfm(minimal, 'file-name')
    expect(parsed!.meta.name).toBe('file-name')
    expect(parsed!.meta.description).toBe('Fallback role text.')
    expect(parsed!.meta.version).toBe('2.0.0')
  })

  it('accepts files without frontmatter', () => {
    const parsed = parseAfm('# Role\n\nBare agent.\n', 'bare')
    expect(parsed).not.toBeNull()
    expect(parsed!.meta.name).toBe('bare')
    expect(parsed!.meta.version).toBe('0.0.0')
  })

  it('returns null for unparsable frontmatter so callers can skip the file', () => {
    expect(parseAfm('---\n: not: valid: yaml: [\n---\n\n# Role\nx\n', 'broken')).toBeNull()
  })

  it('defaults description to empty when no Role section exists', () => {
    const parsed = parseAfm('---\nname: x\n---\n\n# Instructions\n\nonly instructions\n', 'x')
    expect(parsed!.meta.description).toBe('')
  })
})
