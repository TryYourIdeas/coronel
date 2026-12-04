import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'

// Shared parser for Agent-Flavored Markdown (AFM v0.4.0,
// https://wso2.github.io/agent-flavored-markdown/specification/).
// Used by the event agent (subagent registry), the Nitro server
// (/api/agents for the Agents area UI), and the agent editor form.

export interface AfmMeta {
  name: string
  description: string
  version: string
  specVersion?: string
  maxIterations?: number
  model?: string
  iconUrl?: string
}

export interface AfmDocument {
  data: Record<string, any>
  body: string
}

function splitFrontmatter(raw: string): { front: string | null, body: string } {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/)
  if (!match) return { front: null, body: raw }
  return { front: match[1], body: raw.slice(match[0].length) }
}

function roleParagraph(body: string): string {
  const heading = body.match(/^#\s*Role\s*$/im)
  if (!heading || heading.index === undefined) return ''
  const after = body.slice(heading.index + heading[0].length)
  const next = after.search(/^#\s/m)
  const section = next === -1 ? after : after.slice(0, next)
  const paragraph = section
    .split(/\r?\n\s*\r?\n/)
    .map(part => part.trim())
    .find(part => part.length > 0)
  return paragraph ? paragraph.replace(/\s+/g, ' ') : ''
}

// Full document parse: the complete frontmatter data object (unknown keys
// included) plus the body. Returns null when frontmatter exists but cannot
// be parsed, so callers can skip or reject the file instead of guessing.
export function parseAfmDocument(raw: string): AfmDocument | null {
  const { front, body } = splitFrontmatter(raw)
  let data: Record<string, any> = {}
  if (front !== null) {
    try {
      const parsed = parseYaml(front)
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null
      data = parsed
    }
    catch {
      return null
    }
  }
  return { data, body: body.trim() }
}

export function serializeAfm(data: Record<string, any>, body: string): string {
  const content = body.trim()
  if (Object.keys(data).length === 0) return `${content}\n`
  return `---\n${stringifyYaml(data)}---\n\n${content}\n`
}

export function parseAfm(raw: string, fallbackName: string): { meta: AfmMeta, body: string } | null {
  const doc = parseAfmDocument(raw)
  if (!doc) return null
  const data = doc.data
  const description = typeof data.description === 'string' && data.description.trim()
    ? data.description.trim()
    : roleParagraph(doc.body)
  return {
    meta: {
      name: typeof data.name === 'string' && data.name.trim() ? data.name.trim() : fallbackName,
      description,
      version: data.version != null ? String(data.version) : '0.0.0',
      ...(typeof data.spec_version === 'string' ? { specVersion: data.spec_version } : {}),
      ...(Number.isInteger(data.max_iterations) ? { maxIterations: data.max_iterations } : {}),
      ...(data.model && typeof data.model === 'object' && typeof data.model.name === 'string'
        ? { model: data.model.name }
        : {}),
      ...(typeof data.icon_url === 'string' && data.icon_url.trim() ? { iconUrl: data.icon_url.trim() } : {}),
    },
    body: doc.body,
  }
}
