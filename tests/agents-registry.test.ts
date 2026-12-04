import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { BUILTIN_AGENTS, createAgent, listAgents, readAgentRaw, updateAgent } from '../server/utils/agents'
import { parseAfm } from '../shared/afm'

function dirWith(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'planner-agents-reg-'))
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(dir, name), content)
  }
  return dir
}

const DECOMPOSER = '---\nname: "story-decomposer"\ndescription: "Breaks stories into tasks"\nversion: "1.0.0"\nicon_url: "https://example.com/i.png"\n---\n\n# Role\n\nYou decompose.\n\n# Instructions\n\n- work\n'

function validRaw(name: string, description = 'A test agent'): string {
  return `---\nname: "${name}"\ndescription: "${description}"\nversion: "1.0.0"\n---\n\n# Role\n\nYou work.\n\n# Instructions\n\n- do it\n`
}

function expectHttpError(fn: () => unknown, statusCode: number): any {
  try {
    fn()
    expect.unreachable('expected an error')
  }
  catch (err: any) {
    expect(err.statusCode).toBe(statusCode)
    return err
  }
}

beforeEach(() => {
  // createError is provided by tests/setup.ts as a global stub
})

describe('listAgents', () => {
  it('lists built-in agents plus every AFM definition with id, name, description and icon', () => {
    const agents = listAgents(dirWith({ 'story-decomposer.afm.md': DECOMPOSER }))

    const ids = agents.map(a => a.id)
    expect(ids).toContain('event-agent')
    expect(ids).toContain('ai-chat')
    expect(ids).toContain('story-decomposer')

    const afm = agents.find(a => a.id === 'story-decomposer')!
    expect(afm).toMatchObject({
      name: 'story-decomposer',
      description: 'Breaks stories into tasks',
      version: '1.0.0',
      icon: 'https://example.com/i.png',
      source: 'afm',
    })
    for (const builtin of BUILTIN_AGENTS) {
      const found = agents.find(a => a.id === builtin.id)!
      expect(found.source).toBe('builtin')
      expect(found.description.length).toBeGreaterThan(0)
    }
  })

  it('returns only built-ins when the directory is missing', () => {
    const agents = listAgents(join(tmpdir(), 'no-such-agents-dir'))
    expect(agents.map(a => a.id)).toEqual(BUILTIN_AGENTS.map(a => a.id))
  })

  it('skips non-AFM and unparsable files', () => {
    const agents = listAgents(dirWith({
      'good.afm.md': DECOMPOSER,
      'notes.md': '# nope',
      'broken.afm.md': '---\n: bad: yaml: [\n---\n\n# Role\nx\n',
    }))
    expect(agents.filter(a => a.source === 'afm').map(a => a.id)).toEqual(['story-decomposer'])
  })

  it('bounds the result with a limit', () => {
    const files: Record<string, string> = {}
    for (let i = 0; i < 5; i++) {
      files[`agent-${i}.afm.md`] = `---\nname: "agent-${i}"\ndescription: "d${i}"\n---\n\n# Role\n\nr\n`
    }
    const agents = listAgents(dirWith(files), 3)
    expect(agents).toHaveLength(3)
  })
})

describe('createAgent', () => {
  it('validates, writes the slugified AFM file, and returns the entry', () => {
    const dir = dirWith({})
    const entry = createAgent(validRaw('My New Agent'), dir)

    expect(entry).toMatchObject({ id: 'My New Agent', source: 'afm', description: 'A test agent' })
    const file = join(dir, 'my-new-agent.afm.md')
    expect(existsSync(file)).toBe(true)
    expect(parseAfm(readFileSync(file, 'utf8'), 'x')!.meta.name).toBe('My New Agent')
    expect(listAgents(dir).map(a => a.id)).toContain('My New Agent')
  })

  it('rejects an invalid specification with field-level errors', () => {
    const dir = dirWith({})
    const err = expectHttpError(() => createAgent('---\nname: "x"\n---\n\nno sections here\n', dir), 400)
    expect(err.data.fields.role).toBeTruthy()
    expect(err.data.fields.instructions).toBeTruthy()
  })

  it('rejects unparsable frontmatter with a clear form-level error', () => {
    const dir = dirWith({})
    const err = expectHttpError(() => createAgent('---\n: bad: yaml: [\n---\n\n# Role\nr\n\n# Instructions\ni\n', dir), 400)
    expect(err.data.form.toLowerCase()).toContain('parse')
  })

  it('rejects duplicate names, including built-in agent ids', () => {
    const dir = dirWith({ 'story-decomposer.afm.md': DECOMPOSER })
    expectHttpError(() => createAgent(validRaw('story-decomposer'), dir), 409)
    expectHttpError(() => createAgent(validRaw('event-agent'), dir), 409)
  })
})

describe('readAgentRaw', () => {
  it('returns the raw specification for a known afm agent and null otherwise', () => {
    const dir = dirWith({ 'story-decomposer.afm.md': DECOMPOSER })
    expect(readAgentRaw('story-decomposer', dir)).toBe(DECOMPOSER)
    expect(readAgentRaw('missing-agent', dir)).toBeNull()
    expect(readAgentRaw('event-agent', dir)).toBeNull()
  })
})

describe('updateAgent', () => {
  it('persists changed fields to the same file', () => {
    const dir = dirWith({ 'story-decomposer.afm.md': DECOMPOSER })
    const updated = DECOMPOSER.replace('Breaks stories into tasks', 'Splits stories into ordered tasks')

    const entry = updateAgent('story-decomposer', updated, dir)

    expect(entry.description).toBe('Splits stories into ordered tasks')
    expect(readFileSync(join(dir, 'story-decomposer.afm.md'), 'utf8')).toBe(updated)
  })

  it('renames the file when the agent name changes', () => {
    const dir = dirWith({ 'story-decomposer.afm.md': DECOMPOSER })
    const renamed = DECOMPOSER.replace('story-decomposer', 'task-splitter')

    const entry = updateAgent('story-decomposer', renamed, dir)

    expect(entry.id).toBe('task-splitter')
    expect(existsSync(join(dir, 'task-splitter.afm.md'))).toBe(true)
    expect(existsSync(join(dir, 'story-decomposer.afm.md'))).toBe(false)
  })

  it('refuses to update built-in agents', () => {
    const dir = dirWith({})
    expectHttpError(() => updateAgent('event-agent', validRaw('event-agent'), dir), 400)
  })

  it('returns 404 for an unknown agent', () => {
    const dir = dirWith({})
    expectHttpError(() => updateAgent('ghost', validRaw('ghost'), dir), 404)
  })

  it('rejects a rename that collides with an existing agent', () => {
    const dir = dirWith({
      'story-decomposer.afm.md': DECOMPOSER,
      'other.afm.md': validRaw('other'),
    })
    expectHttpError(() => updateAgent('story-decomposer', DECOMPOSER.replace('story-decomposer', 'other'), dir), 409)
  })
})
