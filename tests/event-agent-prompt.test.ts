import { describe, expect, it } from 'vitest'
import {
  buildEventSystemPrompt,
  DEFAULT_EVENT_AGENT_PROMPT,
  EVENT_AGENT_NAME,
  plannerContext,
  resolveEventAgentDef,
} from '../agent/event-agent'
import type { SubagentDef } from '../agent/subagents'
import type { Skill } from '../agent/skills'

const skills: Skill[] = [{ name: 'planner-conventions', description: 'domain rules', body: 'x' }]
const defs: SubagentDef[] = [
  { name: 'general-purpose', description: 'worker', version: '1.0.0', file: '/x.afm.md' },
  { name: EVENT_AGENT_NAME, description: 'the event agent', version: '2.0.0', file: '/ea.afm.md' },
]

describe('resolveEventAgentDef', () => {
  it('finds the definition named event-agent', () => {
    expect(resolveEventAgentDef(defs)?.name).toBe(EVENT_AGENT_NAME)
  })

  it('returns undefined when no event-agent definition exists', () => {
    expect(resolveEventAgentDef([defs[0]!])).toBeUndefined()
  })
})

describe('plannerContext', () => {
  it('carries the runtime sections that must reflect live state', () => {
    const ctx = plannerContext(skills, defs)
    expect(ctx).toContain('planner-conventions: domain rules')
    expect(ctx).toContain('general-purpose: worker')
    expect(ctx).toContain('mcp__')
  })
})

describe('buildEventSystemPrompt', () => {
  it('uses the AFM body when the definition file is available', () => {
    const prompt = buildEventSystemPrompt('# Role\n\nCustom event agent body.\n', skills, defs)
    expect(prompt).toContain('Custom event agent body.')
    expect(prompt).not.toContain(DEFAULT_EVENT_AGENT_PROMPT)
    expect(prompt).toContain('planner-conventions: domain rules')
    expect(prompt).toContain('general-purpose: worker')
  })

  it('falls back to the embedded default when the definition is missing', () => {
    const prompt = buildEventSystemPrompt(null, skills, defs)
    expect(prompt).toContain(DEFAULT_EVENT_AGENT_PROMPT)
    expect(prompt).toContain('# Instructions')
    expect(prompt).toContain('planner-conventions: domain rules')
  })

  it('default prompt keeps the non-negotiable loop-safety rules', () => {
    expect(DEFAULT_EVENT_AGENT_PROMPT).toContain('at most once per run')
    expect(DEFAULT_EVENT_AGENT_PROMPT).toContain('never try to react to your own changes')
  })
})
