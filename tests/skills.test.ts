import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { executeLoadSkill, loadSkills, skillIndexPrompt } from '../agent/skills'

function skillsDirWith(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'planner-skills-'))
  for (const [path, content] of Object.entries(files)) {
    const full = join(dir, path)
    mkdirSync(join(full, '..'), { recursive: true })
    writeFileSync(full, content)
  }
  return dir
}

describe('loadSkills', () => {
  it('parses name, description and body from frontmatter', () => {
    const dir = skillsDirWith({
      'my-skill/SKILL.md': '---\nname: my-skill\ndescription: Does things\n---\n\n# Body\nDo the thing.\n',
    })
    const skills = loadSkills(dir)

    expect(skills).toHaveLength(1)
    expect(skills[0].name).toBe('my-skill')
    expect(skills[0].description).toBe('Does things')
    expect(skills[0].body).toContain('# Body')
    expect(skills[0].body).not.toContain('---')
  })

  it('falls back to the folder name and first content line without frontmatter', () => {
    const dir = skillsDirWith({
      'bare-skill/SKILL.md': '# Title\n\nFirst useful line.\n',
    })
    const [skill] = loadSkills(dir)

    expect(skill.name).toBe('bare-skill')
    expect(skill.description).toBe('First useful line.')
  })

  it('returns an empty list for a missing directory', () => {
    expect(loadSkills(join(tmpdir(), 'definitely-not-here'))).toEqual([])
  })

  it('skips folders without a SKILL.md', () => {
    const dir = skillsDirWith({
      'good/SKILL.md': '---\nname: good\ndescription: ok\n---\nbody\n',
      'notes/readme.txt': 'not a skill',
    })
    expect(loadSkills(dir).map(s => s.name)).toEqual(['good'])
  })
})

describe('skillIndexPrompt', () => {
  it('lists skills as name: description lines', () => {
    const prompt = skillIndexPrompt([
      { name: 'a', description: 'first', body: '' },
      { name: 'b', description: 'second', body: '' },
    ])
    expect(prompt).toBe('- a: first\n- b: second')
  })

  it('reports when no skills are installed', () => {
    expect(skillIndexPrompt([])).toBe('No skills are installed.')
  })
})

describe('executeLoadSkill', () => {
  const skills = [{ name: 'real', description: 'd', body: 'the body' }]

  it('returns the body of a known skill', () => {
    expect(executeLoadSkill(skills, 'real')).toBe('the body')
  })

  it('returns an error listing available skills for an unknown name', () => {
    const result = JSON.parse(executeLoadSkill(skills, 'nope'))
    expect(result.error).toContain('Unknown skill "nope"')
    expect(result.error).toContain('real')
  })
})
