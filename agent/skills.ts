import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

export interface Skill {
  name: string
  description: string
  body: string
}

function parseFrontmatter(raw: string): { meta: Record<string, string>, body: string } {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/)
  if (!match) return { meta: {}, body: raw }
  const meta: Record<string, string> = {}
  for (const line of match[1].split('\n')) {
    const idx = line.indexOf(':')
    if (idx > 0) meta[line.slice(0, idx).trim()] = line.slice(idx + 1).trim()
  }
  return { meta, body: raw.slice(match[0].length) }
}

export function loadSkills(dir: string): Skill[] {
  let entries: string[]
  try {
    entries = readdirSync(dir)
  }
  catch {
    return []
  }
  const skills: Skill[] = []
  for (const entry of entries) {
    let raw: string
    try {
      raw = readFileSync(join(dir, entry, 'SKILL.md'), 'utf8')
    }
    catch {
      continue
    }
    const { meta, body } = parseFrontmatter(raw)
    const firstLine = body.split('\n').find(l => l.trim() && !l.trim().startsWith('#')) ?? ''
    skills.push({
      name: meta.name || entry,
      description: meta.description || firstLine.slice(0, 200),
      body,
    })
  }
  return skills
}

export function skillIndexPrompt(skills: Skill[]): string {
  if (!skills.length) return 'No skills are installed.'
  return skills.map(s => `- ${s.name}: ${s.description}`).join('\n')
}

export const loadSkillTool = {
  name: 'load_skill',
  description: 'Load the full instructions of one installed skill by name. Load relevant skills before acting on an event.',
  input_schema: {
    type: 'object' as const,
    properties: {
      name: { type: 'string', description: 'Skill name exactly as listed in the system prompt' },
    },
    required: ['name'],
  },
}

export function executeLoadSkill(skills: Skill[], name: unknown): string {
  const skill = skills.find(s => s.name === name)
  if (!skill) {
    return JSON.stringify({ error: `Unknown skill "${String(name)}". Available: ${skills.map(s => s.name).join(', ') || 'none'}` })
  }
  return skill.body
}
