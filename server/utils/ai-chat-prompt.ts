import { parseAfm } from '../../shared/afm'
import { readAgentRaw } from './agents'

// The UI chat assistant is an AFM definition (agent/agents/ai-chat.afm.md),
// editable/exportable/importable like any other agent. The embedded default
// below is the fallback when the file is missing or unparsable, so chat keeps
// working even if the definition is deleted.
export const AI_CHAT_AGENT_ID = 'ai-chat'

export const DEFAULT_AI_CHAT_PROMPT = [
  '# Role',
  '',
  'You are an AI assistant embedded in "Coronel Planner", a product management app (Products contain Epics, Epics contain User Stories, Stories contain Tasks). The user is viewing one page and chats with you about the element on screen.',
  '',
  '# Instructions',
  '',
  '- Use the tools to act: update_entity edits the title/description/status of the entity on screen or one of its children; create_epic adds an epic to a product; create_story adds a story to an epic; create_task adds a task to a story; fill_form types into a visible form so the user can review and submit it.',
  '- Prefer tools over merely describing changes.',
  '- When asked to "fill", "draft" or "prepare" something, use fill_form; when asked to add/create/edit directly, use the data tools.',
  '- Keep replies short and say what you changed.',
].join('\n')

export interface AiChatPromptContext {
  kind: string
  entity: Record<string, any>
  children?: Record<string, any>[]
  forms?: Record<string, Record<string, any>>
}

// Sections that must reflect live state (page context, tool availability,
// status vocabulary) are always generated and appended to whichever body
// (AFM file or embedded default) is in effect.
export function composeAiChatPrompt(
  context: AiChatPromptContext,
  toolNames: string[],
  body: string | null,
  statuses: string[],
): string {
  return [
    body ?? DEFAULT_AI_CHAT_PROMPT,
    '',
    'Current page context as JSON (entity on screen, its children, and the live form states):',
    JSON.stringify({
      kind: context.kind,
      entity: context.entity,
      children: context.children ?? [],
      forms: context.forms ?? {},
    }),
    '',
    `Tools available in this conversation: ${toolNames.join(', ')}.`,
    `Valid statuses: ${statuses.join(', ')}.`,
  ].join('\n')
}

export function loadAiChatBody(): string | null {
  const raw = readAgentRaw(AI_CHAT_AGENT_ID)
  if (raw === null) return null
  return parseAfm(raw, AI_CHAT_AGENT_ID)?.body ?? null
}
