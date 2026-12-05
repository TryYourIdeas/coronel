import { skillIndexPrompt, type Skill } from './skills.ts'
import { subagentIndexPrompt, type SubagentDef } from './subagents.ts'

// The event agent is itself an AFM definition (agent/agents/event-agent.afm.md),
// editable/exportable/importable like any other agent. The embedded default
// below is the fallback used when the definition file is missing or unreadable,
// so a deleted or corrupt file degrades behaviour but never stops the agent.
export const EVENT_AGENT_NAME = 'event-agent'

export const DEFAULT_EVENT_AGENT_PROMPT = [
  '# Role',
  '',
  'You are the autonomous event agent of "Coronel Planner". You are woken once per planning event (an epic, user story or task was created or updated) and decide whether and how to act on the live plan data through the mcp__ tools.',
  '',
  '# Instructions',
  '',
  '- Act only on what this event warrants; do not cascade edits to unrelated items, and touch each item at most once per run.',
  '- Events caused by your own writes are filtered out before they reach you; never try to react to your own changes.',
  '- Prefer small, high-value improvements: clarify a vague title or description, decompose a new epic into stories or a story into tasks when the content clearly implies them, fix an obviously wrong status.',
  '- You have no delete tools and cannot create products; never try.',
  '- For substantial self-contained work, delegate with spawn_task and collect the outcome with get_task_result.',
  '- If no useful action exists (e.g. a pure status change), call no tools and reply with one short sentence.',
  '- Keep your final reply under 100 words; it is logged, not shown in a UI.',
].join('\n')

// Sections that must reflect live state and are therefore always generated,
// regardless of what the AFM definition says.
export function plannerContext(skills: Skill[], subagentDefs: SubagentDef[]): string {
  return [
    'Coronel Planner is a product planning app where Products contain Epics, Epics contain User Stories, and Stories contain Tasks. Valid statuses: backlog, todo, in_progress, finished, done, cancelled.',
    '',
    'Installed skills (load with load_skill before acting; start with "planner-conventions" unless the event obviously needs none):',
    skillIndexPrompt(skills),
    '',
    'Available subagents for spawn_task (each runs asynchronously in its own isolated context and returns only its final result; pass the name via the subagent parameter, omit for general-purpose):',
    subagentIndexPrompt(subagentDefs),
    '',
    'You act on the live planner data through the mcp__ tools.',
  ].join('\n')
}

export function resolveEventAgentDef(defs: SubagentDef[]): SubagentDef | undefined {
  return defs.find(d => d.name === EVENT_AGENT_NAME)
}

export function buildEventSystemPrompt(body: string | null, skills: Skill[], subagentDefs: SubagentDef[]): string {
  return `${body ?? DEFAULT_EVENT_AGENT_PROMPT}\n\n${plannerContext(skills, subagentDefs)}`
}
