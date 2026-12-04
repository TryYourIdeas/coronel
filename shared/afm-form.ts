import { parseAfmDocument, serializeAfm } from './afm'

// Form model for editing AFM agent definitions. Structured fields cover the
// common spec sections; unknown frontmatter keys are preserved verbatim in
// `extra` (and unknown `model` sub-keys in `modelExtra`) so that
// load → save round-trips lose nothing.

export interface AfmFormState {
  name: string
  description: string
  version: string
  specVersion: string
  author: string
  license: string
  iconUrl: string
  maxIterations: string
  modelName: string
  modelProvider: string
  modelUrl: string
  modelExtra: Record<string, unknown>
  role: string
  instructions: string
  bodyRest: string
  extra: Record<string, unknown>
}

const KNOWN_KEYS = new Set([
  'spec_version',
  'name',
  'description',
  'version',
  'author',
  'license',
  'icon_url',
  'max_iterations',
  'model',
])

const KNOWN_MODEL_KEYS = new Set(['name', 'provider', 'url'])

export function emptyAfmForm(): AfmFormState {
  return {
    name: '',
    description: '',
    version: '1.0.0',
    specVersion: '0.4.0',
    author: '',
    license: '',
    iconUrl: '',
    maxIterations: '',
    modelName: '',
    modelProvider: '',
    modelUrl: '',
    modelExtra: {},
    role: '',
    instructions: '',
    bodyRest: '',
    extra: {},
  }
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v))

function splitSections(body: string): { role: string, instructions: string, rest: string[] } {
  let role = ''
  let instructions = ''
  const rest: string[] = []
  const chunks = body.split(/\n(?=# )/)
  for (const chunk of chunks) {
    const trimmed = chunk.trim()
    if (!trimmed) continue
    const headingMatch = trimmed.match(/^#\s+(.*)/)
    if (!headingMatch) {
      rest.push(trimmed)
      continue
    }
    const heading = headingMatch[1]!.trim().toLowerCase()
    const content = trimmed.slice(headingMatch[0].length).trim()
    if (heading === 'role' && !role) role = content
    else if (heading === 'instructions' && !instructions) instructions = content
    else rest.push(trimmed)
  }
  return { role, instructions, rest }
}

export function afmToForm(raw: string): { state: AfmFormState } | { error: string } {
  const doc = parseAfmDocument(raw)
  if (!doc) {
    return { error: 'Could not parse the specification: the YAML frontmatter is invalid.' }
  }
  const data = doc.data
  const extra: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(data)) {
    if (!KNOWN_KEYS.has(key)) extra[key] = value
  }
  const model = data.model && typeof data.model === 'object' ? data.model : {}
  const modelExtra: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(model)) {
    if (!KNOWN_MODEL_KEYS.has(key)) modelExtra[key] = value
  }
  const { role, instructions, rest } = splitSections(doc.body)
  return {
    state: {
      name: str(data.name),
      description: str(data.description),
      version: str(data.version),
      specVersion: str(data.spec_version),
      author: str(data.author),
      license: str(data.license),
      iconUrl: str(data.icon_url),
      maxIterations: data.max_iterations == null ? '' : String(data.max_iterations),
      modelName: str(model.name),
      modelProvider: str(model.provider),
      modelUrl: str(model.url),
      modelExtra,
      role,
      instructions,
      bodyRest: rest.join('\n\n'),
      extra,
    },
  }
}

export function formToAfm(state: AfmFormState): string {
  const data: Record<string, any> = {}
  if (state.specVersion.trim()) data.spec_version = state.specVersion.trim()
  if (state.name.trim()) data.name = state.name.trim()
  if (state.description.trim()) data.description = state.description.trim()
  if (state.version.trim()) data.version = state.version.trim()
  if (state.author.trim()) data.author = state.author.trim()
  if (state.license.trim()) data.license = state.license.trim()
  if (state.iconUrl.trim()) data.icon_url = state.iconUrl.trim()
  if (state.maxIterations.trim()) data.max_iterations = Number(state.maxIterations.trim())
  const hasModel = state.modelName.trim() || state.modelProvider.trim() || state.modelUrl.trim() || Object.keys(state.modelExtra).length
  if (hasModel) {
    data.model = {
      ...(state.modelName.trim() ? { name: state.modelName.trim() } : {}),
      ...(state.modelProvider.trim() ? { provider: state.modelProvider.trim() } : {}),
      ...(state.modelUrl.trim() ? { url: state.modelUrl.trim() } : {}),
      ...state.modelExtra,
    }
  }
  Object.assign(data, state.extra)

  const bodyParts = [`# Role\n\n${state.role.trim()}`, `# Instructions\n\n${state.instructions.trim()}`]
  if (state.bodyRest.trim()) bodyParts.push(state.bodyRest.trim())
  return serializeAfm(data, bodyParts.join('\n\n'))
}

const SEMVER = /^\d+\.\d+\.\d+$/
const POSITIVE_INT = /^[1-9][0-9]*$/
const HTTP_URL = /^https?:\/\/\S+$/

// Field-level validation shared by the editor UI (inline errors, blocked
// save) and the server (400 responses with per-field messages). Per the AFM
// spec the frontmatter fields are optional, but the body MUST contain
// # Role and # Instructions; name is required because it identifies the
// definition file and the delegation target.
export function validateAfmForm(state: AfmFormState): Record<string, string> {
  const errors: Record<string, string> = {}
  if (!state.name.trim()) errors.name = 'Name is required.'
  if (!state.role.trim()) errors.role = 'A "# Role" section is required by the AFM specification.'
  if (!state.instructions.trim()) {
    errors.instructions = 'An "# Instructions" section is required by the AFM specification.'
  }
  if (state.version.trim() && !SEMVER.test(state.version.trim())) {
    errors.version = 'Version must be semantic (MAJOR.MINOR.PATCH), e.g. 1.0.0.'
  }
  if (state.maxIterations.trim() && !POSITIVE_INT.test(state.maxIterations.trim())) {
    errors.maxIterations = 'Max iterations must be a positive whole number.'
  }
  if (state.iconUrl.trim() && !HTTP_URL.test(state.iconUrl.trim())) {
    errors.iconUrl = 'Icon URL must be an http(s) URL.'
  }
  return errors
}

// Convenience for the server: validate a raw AFM document end to end.
export function validateAfmRaw(raw: string): { errors: Record<string, string> } | { error: string } {
  const parsed = afmToForm(raw)
  if ('error' in parsed) return { error: parsed.error }
  const errors = validateAfmForm(parsed.state)
  return { errors }
}
