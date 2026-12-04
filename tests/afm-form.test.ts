import { describe, expect, it } from 'vitest'
import { parseAfm, parseAfmDocument, serializeAfm } from '../shared/afm'
import { afmToForm, emptyAfmForm, formToAfm, validateAfmForm, type AfmFormState } from '../shared/afm-form'

const FULL_DOC = [
  '---',
  'spec_version: "0.4.0"',
  'name: "story-decomposer"',
  'description: "Breaks stories into tasks"',
  'version: "1.2.0"',
  'author: "Jane <jane@example.com>"',
  'license: "MIT"',
  'icon_url: "https://example.com/icon.png"',
  'max_iterations: 7',
  'model:',
  '  name: "small-model"',
  '  provider: "anthropic"',
  'interfaces:',
  '  - type: consolechat',
  'tools:',
  '  mcp:',
  '    - name: "planner"',
  '---',
  '',
  '# Role',
  '',
  'You decompose stories into tasks.',
  '',
  '# Instructions',
  '',
  '- Read the story first.',
  '- Create 2-6 tasks.',
  '',
  '# Examples',
  '',
  'Some extra section.',
].join('\n')

function validState(overrides: Partial<AfmFormState> = {}): AfmFormState {
  return {
    ...emptyAfmForm(),
    name: 'my-agent',
    description: 'Does things',
    role: 'You are a worker.',
    instructions: '- Do the work.',
    ...overrides,
  }
}

describe('parseAfmDocument / serializeAfm', () => {
  it('round-trips the full frontmatter data object', () => {
    const parsed = parseAfmDocument(FULL_DOC)
    expect(parsed).not.toBeNull()
    expect(parsed!.data.name).toBe('story-decomposer')
    expect(parsed!.data.interfaces).toEqual([{ type: 'consolechat' }])

    const reserialized = serializeAfm(parsed!.data, parsed!.body)
    const reparsed = parseAfmDocument(reserialized)
    expect(reparsed!.data).toEqual(parsed!.data)
    expect(reparsed!.body).toContain('You decompose stories into tasks.')
  })

  it('returns null for unparsable frontmatter', () => {
    expect(parseAfmDocument('---\n: bad: yaml: [\n---\n\n# Role\nx\n')).toBeNull()
  })
})

describe('emptyAfmForm', () => {
  it('starts with spec defaults and empty content', () => {
    const state = emptyAfmForm()
    expect(state.specVersion).toBe('0.4.0')
    expect(state.version).toBe('1.0.0')
    expect(state.name).toBe('')
    expect(state.extra).toEqual({})
  })
})

describe('afmToForm', () => {
  it('maps every structured field and keeps unknown frontmatter keys in extra', () => {
    const result = afmToForm(FULL_DOC)
    expect('error' in result).toBe(false)
    const state = (result as { state: AfmFormState }).state
    expect(state).toMatchObject({
      name: 'story-decomposer',
      description: 'Breaks stories into tasks',
      version: '1.2.0',
      specVersion: '0.4.0',
      author: 'Jane <jane@example.com>',
      license: 'MIT',
      iconUrl: 'https://example.com/icon.png',
      maxIterations: '7',
      modelName: 'small-model',
      modelProvider: 'anthropic',
      role: 'You decompose stories into tasks.',
    })
    expect(state.instructions).toContain('Create 2-6 tasks')
    expect(state.extra).toEqual({ interfaces: [{ type: 'consolechat' }], tools: { mcp: [{ name: 'planner' }] } })
    expect(state.bodyRest).toContain('# Examples')
  })

  it('reports a clear error for an unparsable specification', () => {
    const result = afmToForm('---\n: bad: yaml: [\n---\n\n# Role\nx\n')
    expect('error' in result).toBe(true)
    expect((result as { error: string }).error.toLowerCase()).toContain('parse')
  })

  it('handles a document without frontmatter', () => {
    const result = afmToForm('# Role\n\nBare.\n\n# Instructions\n\n- go\n')
    const state = (result as { state: AfmFormState }).state
    expect(state.name).toBe('')
    expect(state.role).toBe('Bare.')
    expect(state.instructions).toBe('- go')
  })
})

describe('formToAfm', () => {
  it('serializes to a document the AFM parser accepts with required sections', () => {
    const raw = formToAfm(validState({ maxIterations: '5', modelName: 'm', iconUrl: 'https://x/i.png' }))
    const parsed = parseAfm(raw, 'fallback')
    expect(parsed).not.toBeNull()
    expect(parsed!.meta.name).toBe('my-agent')
    expect(parsed!.meta.description).toBe('Does things')
    expect(parsed!.meta.maxIterations).toBe(5)
    expect(parsed!.meta.model).toBe('m')
    expect(parsed!.meta.iconUrl).toBe('https://x/i.png')
    expect(parsed!.body).toContain('# Role')
    expect(parsed!.body).toContain('# Instructions')
  })

  it('omits empty optional fields', () => {
    const raw = formToAfm(validState())
    expect(raw).not.toContain('icon_url')
    expect(raw).not.toContain('max_iterations')
    expect(raw).not.toContain('model:')
    expect(raw).toContain('name: my-agent')
  })

  it('round-trips a full specification without losing fields', () => {
    const first = afmToForm(FULL_DOC) as { state: AfmFormState }
    const raw2 = formToAfm(first.state)
    const second = afmToForm(raw2) as { state: AfmFormState }
    expect(second.state).toEqual(first.state)

    const original = parseAfmDocument(FULL_DOC)!
    const reparsed = parseAfmDocument(raw2)!
    expect(reparsed.data).toEqual(original.data)
  })
})

describe('validateAfmForm', () => {
  it('accepts a minimal valid form', () => {
    expect(validateAfmForm(validState())).toEqual({})
  })

  it('requires name, role and instructions (the spec mandates # Role and # Instructions)', () => {
    const errors = validateAfmForm(emptyAfmForm())
    expect(errors.name).toBeTruthy()
    expect(errors.role).toBeTruthy()
    expect(errors.instructions).toBeTruthy()
  })

  it('rejects a malformed semver version', () => {
    const errors = validateAfmForm(validState({ version: '1.0' }))
    expect(errors.version).toBeTruthy()
    expect(validateAfmForm(validState({ version: '1.0.0' }))).toEqual({})
  })

  it('rejects non-integer or non-positive max_iterations', () => {
    expect(validateAfmForm(validState({ maxIterations: 'abc' })).maxIterations).toBeTruthy()
    expect(validateAfmForm(validState({ maxIterations: '0' })).maxIterations).toBeTruthy()
    expect(validateAfmForm(validState({ maxIterations: '7' }))).toEqual({})
  })

  it('rejects a non-URL icon_url', () => {
    expect(validateAfmForm(validState({ iconUrl: 'not a url' })).iconUrl).toBeTruthy()
    expect(validateAfmForm(validState({ iconUrl: 'https://x/i.png' }))).toEqual({})
  })
})
