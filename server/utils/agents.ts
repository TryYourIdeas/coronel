import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseAfm } from '../../shared/afm'
import { afmToForm, validateAfmRaw } from '../../shared/afm-form'

export interface AgentEntry {
  id: string
  name: string
  description: string
  version: string
  icon: string | null
  source: 'builtin' | 'afm'
}

export const BUILTIN_AGENTS: AgentEntry[] = [
  {
    id: 'event-agent',
    name: 'Event agent',
    description: 'Autonomous planning agent woken by MQTT events whenever an epic, story or task is created or updated. Acts through the planner MCP tools within its installed skills.',
    version: '1.0.0',
    icon: null,
    source: 'builtin',
  },
  {
    id: 'ai-chat',
    name: 'UI chat assistant',
    description: 'Page-scoped chat assistant embedded in the web UI. Edits the entity on screen, drafts into visible forms, and creates stories and tasks on request.',
    version: '1.0.0',
    icon: null,
    source: 'builtin',
  },
]

export function agentsDir(override?: string): string {
  return override || process.env.AGENTS_DIR || join(process.cwd(), 'agent', 'agents')
}

export function listAgents(
  dir: string = agentsDir(),
  limit = 100,
): AgentEntry[] {
  const agents: AgentEntry[] = [...BUILTIN_AGENTS]

  let entries: string[] = []
  try {
    entries = readdirSync(dir)
  }
  catch {
    return agents.slice(0, limit)
  }

  for (const entry of entries) {
    if (!entry.endsWith('.afm.md') && !entry.endsWith('.afm')) continue
    let raw: string
    try {
      raw = readFileSync(join(dir, entry), 'utf8')
    }
    catch {
      continue
    }
    const fallbackName = entry.endsWith('.afm.md') ? entry.slice(0, -'.afm.md'.length) : entry.slice(0, -'.afm'.length)
    const parsed = parseAfm(raw, fallbackName)
    if (!parsed) continue
    agents.push({
      id: parsed.meta.name,
      name: parsed.meta.name,
      description: parsed.meta.description,
      version: parsed.meta.version,
      icon: parsed.meta.iconUrl ?? null,
      source: 'afm',
    })
  }

  return agents.slice(0, Math.max(1, limit))
}

function isBuiltin(id: string): boolean {
  return BUILTIN_AGENTS.some(b => b.id === id)
}

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'agent'
}

function afmFiles(dir: string): string[] {
  try {
    return readdirSync(dir).filter(e => e.endsWith('.afm.md') || e.endsWith('.afm'))
  }
  catch {
    return []
  }
}

function findFileFor(id: string, dir: string): string | null {
  const slug = slugify(id)
  for (const entry of afmFiles(dir)) {
    if (entry === `${slug}.afm.md` || entry === `${slug}.afm`) return join(dir, entry)
  }
  for (const entry of afmFiles(dir)) {
    const file = join(dir, entry)
    try {
      const parsed = parseAfm(readFileSync(file, 'utf8'), '')
      if (parsed && parsed.meta.name === id) return file
    }
    catch {
      // skip unreadable file
    }
  }
  return null
}

function assertValidRaw(raw: string) {
  const result = validateAfmRaw(raw)
  if ('error' in result) {
    throw createError({ statusCode: 400, statusMessage: result.error, data: { form: result.error } })
  }
  if (Object.keys(result.errors).length > 0) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid agent specification', data: { fields: result.errors } })
  }
}

function entryFor(raw: string, fallbackName: string): AgentEntry {
  const parsed = parseAfm(raw, fallbackName)!
  return {
    id: parsed.meta.name,
    name: parsed.meta.name,
    description: parsed.meta.description,
    version: parsed.meta.version,
    icon: parsed.meta.iconUrl ?? null,
    source: 'afm',
  }
}

export function readAgentRaw(id: string, dirOverride?: string): string | null {
  if (isBuiltin(id)) return null
  const file = findFileFor(id, agentsDir(dirOverride))
  if (!file) return null
  try {
    return readFileSync(file, 'utf8')
  }
  catch {
    return null
  }
}

export function createAgent(raw: string, dirOverride?: string): AgentEntry {
  const dir = agentsDir(dirOverride)
  assertValidRaw(raw)
  const form = afmToForm(raw)
  if ('error' in form) throw createError({ statusCode: 400, statusMessage: form.error, data: { form: form.error } })
  const name = form.state.name
  if (isBuiltin(name) || findFileFor(name, dir)) {
    throw createError({ statusCode: 409, statusMessage: `Agent "${name}" already exists` })
  }
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${slugify(name)}.afm.md`)
  if (existsSync(file)) {
    throw createError({ statusCode: 409, statusMessage: `Agent file "${slugify(name)}.afm.md" already exists` })
  }
  writeFileSync(file, raw)
  return entryFor(raw, name)
}

export function updateAgent(id: string, raw: string, dirOverride?: string): AgentEntry {
  const dir = agentsDir(dirOverride)
  if (isBuiltin(id)) {
    throw createError({ statusCode: 400, statusMessage: 'Built-in agents are defined in code and cannot be edited' })
  }
  const file = findFileFor(id, dir)
  if (!file) {
    throw createError({ statusCode: 404, statusMessage: `No agent definition with id "${id}"` })
  }
  assertValidRaw(raw)
  const form = afmToForm(raw)
  if ('error' in form) throw createError({ statusCode: 400, statusMessage: form.error, data: { form: form.error } })
  const name = form.state.name
  if (isBuiltin(name)) {
    throw createError({ statusCode: 409, statusMessage: `"${name}" is reserved for a built-in agent` })
  }
  const target = join(dir, `${slugify(name)}.afm.md`)
  if (target !== file) {
    const collision = findFileFor(name, dir)
    if ((collision && collision !== file) || existsSync(target)) {
      throw createError({ statusCode: 409, statusMessage: `Agent "${name}" already exists` })
    }
  }
  writeFileSync(target, raw)
  if (target !== file) unlinkSync(file)
  return entryFor(raw, name)
}
