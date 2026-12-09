import { describe, expect, it } from 'vitest'
import { diffLines, diffReferences, exportFilename, reportMarkdown } from '../shared/reports'
import type { ReportReference } from '../shared/types'

function reference(resultId: string, text: string): ReportReference {
  return { resultId, questionId: 'q1', text }
}

describe('diffLines', () => {
  it('marks added and removed lines while keeping shared context', () => {
    expect(diffLines('one\ntwo', 'one\nthree')).toEqual([
      { type: 'same', text: 'one' },
      { type: 'removed', text: 'two' },
      { type: 'added', text: 'three' },
    ])
  })

  it('handles identical and empty sides', () => {
    expect(diffLines('a\nb', 'a\nb')).toEqual([
      { type: 'same', text: 'a' },
      { type: 'same', text: 'b' },
    ])
    expect(diffLines('', 'a')).toEqual([{ type: 'added', text: 'a' }])
    expect(diffLines('a', '')).toEqual([{ type: 'removed', text: 'a' }])
    expect(diffLines('', '')).toEqual([])
  })
})

describe('diffReferences', () => {
  it('reports added and removed references', () => {
    expect(diffReferences(
      [reference('r1', 'Alpha'), reference('r2', 'Beta')],
      [reference('r2', 'Beta'), reference('r3', 'Gamma')],
    )).toEqual({
      added: [reference('r3', 'Gamma')],
      removed: [reference('r1', 'Alpha')],
    })
  })
})

describe('reportMarkdown', () => {
  it('renders the title, content and a references section with attribution', () => {
    const markdown = reportMarkdown({
      title: 'Findings',
      content: 'First paragraph.\n\nSecond paragraph.',
      references: [reference('r1', 'https://example.com/paper')],
    })

    expect(markdown).toContain('# Findings')
    expect(markdown).toContain('First paragraph.')
    expect(markdown).toContain('Second paragraph.')
    expect(markdown).toContain('## References')
    expect(markdown).toContain('- https://example.com/paper')
    expect(markdown).toContain('question q1')
  })

  it('omits the references section when there are none', () => {
    const markdown = reportMarkdown({ title: 'Empty refs', content: 'Body' })
    expect(markdown).not.toContain('## References')
    expect(markdown).toContain('Body')
  })
})

describe('exportFilename', () => {
  it('slugifies the project and report names', () => {
    expect(exportFilename('My Project', 'Findings: Part 1')).toBe('my-project-findings-part-1.md')
  })

  it('appends the version when exporting a past version', () => {
    expect(exportFilename('P', 'R', 3)).toBe('p-r-v3.md')
  })
})