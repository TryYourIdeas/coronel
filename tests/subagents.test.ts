import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadSubagentBody, loadSubagentDefs, subagentIndexPrompt } from '../agent/subagents'

function agentsDirWith(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'planner-agents-'))
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(join(dir, name, '..'), { recursive: true })
    writeFileSync(join(dir, name), content)
  }
  return dir
}

const FULL_AFM = [
  '---',
  'spec_version: "0.4.0"',
  'name: "story-decomposer"',
  'description: "Breaks stories into tasks"',
  'version: "1.2.0"',
  'max_iterations: 7',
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

describe('loadSubagentDefs', () => {
  it('parses frontmatter fields and keeps only metadata in memory', () => {
    const defs = loadSubagentDefs(agentsDirWith({ 'decomposer.afm.md': FULL_AFM }))

    expect(defs).toHaveLength(1)
    expect(defs[0]).toMatchObject({
      name: 'story-decomposer',
      description: 'Breaks stories into tasks',
      version: '1.2.0',
      specVersion: '0.4.0',
      maxIterations: 7,
      model: 'small-model',
    })
    // The body must NOT be part of the in-memory definition.
    expect(JSON.stringify(defs[0])).not.toContain('You decompose stories')
  })

  it('defaults name to the file name without the .afm.md extension', () => {
    const noName = FULL_AFM.replace('name: "story-decomposer"\n', '')
    const defs = loadSubagentDefs(agentsDirWith({ 'my-worker.afm.md': noName }))
    expect(defs[0].name).toBe('my-worker')
  })

  it('accepts the bare .afm extension', () => {
    const defs = loadSubagentDefs(agentsDirWith({ 'bare.afm': FULL_AFM }))
    expect(defs.map(d => d.name)).toEqual(['story-decomposer'])
  })

  it('defaults description to the first paragraph of the # Role section', () => {
    const noDescription = FULL_AFM.replace('description: "Breaks stories into tasks"\n', '')
    const defs = loadSubagentDefs(agentsDirWith({ 'd.afm.md': noDescription }))
    expect(defs[0].description).toBe('You decompose stories.')
  })

  it('ignores files that are not AFM definitions', () => {
    const defs = loadSubagentDefs(agentsDirWith({
      'real.afm.md': FULL_AFM,
      'notes.md': '# not an agent',
      'README.txt': 'hello',
    }))
    expect(defs.map(d => d.name)).toEqual(['story-decomposer'])
  })

  it('skips files with unparsable frontmatter instead of failing', () => {
    const defs = loadSubagentDefs(agentsDirWith({
      'broken.afm.md': '---\n: not: valid: yaml: [\n---\n\n# Role\nx\n',
      'good.afm.md': FULL_AFM,
    }))
    expect(defs.map(d => d.name)).toEqual(['story-decomposer'])
  })

  it('returns an empty list for a missing directory', () => {
    expect(loadSubagentDefs(join(tmpdir(), 'definitely-not-here'))).toEqual([])
  })

  it('defaults version to 0.0.0 and leaves optional numeric fields undefined', () => {
    const defs = loadSubagentDefs(agentsDirWith({
      'min.afm.md': '---\nname: min\n---\n\n# Role\n\nr\n\n# Instructions\n\ni\n',
    }))
    expect(defs[0]).toMatchObject({ name: 'min', version: '0.0.0' })
    expect(defs[0].maxIterations).toBeUndefined()
    expect(defs[0].model).toBeUndefined()
  })
})

describe('loadSubagentBody', () => {
  it('returns the body without frontmatter, read from disk on demand', () => {
    const dir = agentsDirWith({ 'd.afm.md': FULL_AFM })
    const [def] = loadSubagentDefs(dir)

    const body = loadSubagentBody(def)
    expect(body).toContain('# Role')
    expect(body).toContain('You decompose stories.')
    expect(body).toContain('- Do the work.')
    expect(body).not.toContain('spec_version')

    // Edited after the index was built: the body is loaded per request, not cached.
    writeFileSync(join(dir, 'd.afm.md'), FULL_AFM.replace('You decompose stories.', 'You decompose stories well.'))
    expect(loadSubagentBody(def)).toContain('You decompose stories well.')
  })
})

describe('subagentIndexPrompt', () => {
  it('lists subagents as name: description lines', () => {
    const dir = agentsDirWith({ 'd.afm.md': FULL_AFM })
    expect(subagentIndexPrompt(loadSubagentDefs(dir))).toBe('- story-decomposer: Breaks stories into tasks')
  })

  it('reports when no subagents are defined', () => {
    expect(subagentIndexPrompt([])).toBe('No subagents are defined.')
  })
})
