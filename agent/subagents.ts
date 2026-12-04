import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { parseAfm } from '../shared/afm.ts'

// Agent-Flavored Markdown (AFM v0.4.0, https://wso2.github.io/agent-flavored-markdown/):
// .afm.md/.afm files with YAML frontmatter plus a body containing # Role and
// # Instructions. Only the frontmatter is kept in memory; the body is read
// from disk when a subagent is actually spawned. Parsing is shared with the
// Nitro server (/api/agents) via shared/afm.ts.
export interface SubagentDef {
  name: string
  description: string
  version: string
  specVersion?: string
  maxIterations?: number
  model?: string
  iconUrl?: string
  file: string
}

export function loadSubagentDefs(dir: string): SubagentDef[] {
  let entries: string[]
  try {
    entries = readdirSync(dir)
  }
  catch {
    return []
  }
  const defs: SubagentDef[] = []
  for (const entry of entries) {
    if (!entry.endsWith('.afm.md') && !entry.endsWith('.afm')) continue
    const file = join(dir, entry)
    let raw: string
    try {
      raw = readFileSync(file, 'utf8')
    }
    catch {
      continue
    }
    const fallbackName = entry.endsWith('.afm.md') ? entry.slice(0, -'.afm.md'.length) : entry.slice(0, -'.afm'.length)
    const parsed = parseAfm(raw, fallbackName)
    if (!parsed) continue
    defs.push({ ...parsed.meta, file })
  }
  return defs
}

export function loadSubagentBody(def: SubagentDef): string {
  return parseAfm(readFileSync(def.file, 'utf8'), def.name)?.body ?? ''
}

export function subagentIndexPrompt(defs: SubagentDef[]): string {
  if (!defs.length) return 'No subagents are defined.'
  return defs.map(d => `- ${d.name}: ${d.description}`).join('\n')
}
