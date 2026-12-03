import Anthropic from '@anthropic-ai/sdk'
import { STATUSES, createItem, getItem, updateItem } from './store'

export interface AiContext {
  kind: 'epic' | 'story'
  entity: Record<string, any>
  children: Record<string, any>[]
  forms: Record<string, Record<string, any>>
}

export interface AiActions {
  formUpdates: { form: string, fields: Record<string, any> }[]
  dataChanges: string[]
}

const EDITABLE_COLLECTIONS = ['epics', 'stories', 'tasks'] as const

let cached: { apiKey: string, baseURL: string, client: Anthropic } | null = null

export function getAnthropicClient(): Anthropic {
  const apiKey = process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN
  if (!apiKey) {
    throw createError({
      statusCode: 503,
      statusMessage: 'AI is not configured. Set ANTHROPIC_API_KEY (and optionally ANTHROPIC_BASE_URL and ANTHROPIC_MODEL) in the server environment and restart it.',
    })
  }
  const baseURL = process.env.ANTHROPIC_BASE_URL || ''
  if (!cached || cached.apiKey !== apiKey || cached.baseURL !== baseURL) {
    cached = { apiKey, baseURL, client: new Anthropic({ apiKey, baseURL: baseURL || undefined }) }
  }
  return cached.client
}

export function aiModel(): string {
  return process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-20250514'
}

export function buildTools(context: AiContext): Anthropic.Tool[] {
  const formNames = Object.keys(context.forms ?? {})
  const tools: Anthropic.Tool[] = [
    {
      name: 'update_entity',
      description: 'Update the title, description and/or status of the epic, story or task on screen, or one of its child stories/tasks.',
      input_schema: {
        type: 'object' as const,
        properties: {
          collection: { type: 'string', enum: [...EDITABLE_COLLECTIONS], description: 'epics, stories or tasks' },
          id: { type: 'string', description: 'Id of the entity to update (see context)' },
          title: { type: 'string' },
          description: { type: 'string' },
          status: { type: 'string', enum: [...STATUSES] },
        },
        required: ['collection', 'id'],
      },
    },
    {
      name: 'create_story',
      description: 'Create a new user story under an epic. epic_id defaults to the epic on screen.',
      input_schema: {
        type: 'object' as const,
        properties: {
          epic_id: { type: 'string' },
          title: { type: 'string' },
          description: { type: 'string' },
        },
        required: ['title'],
      },
    },
    {
      name: 'create_task',
      description: 'Create a new task under a user story. story_id defaults to the story on screen.',
      input_schema: {
        type: 'object' as const,
        properties: {
          story_id: { type: 'string' },
          title: { type: 'string' },
          description: { type: 'string' },
        },
        required: ['title'],
      },
    },
  ]
  if (formNames.length) {
    tools.push({
      name: 'fill_form',
      description: 'Fill fields of one of the forms currently visible on screen so the user can review before submitting. Only modifies the form, not stored data.',
      input_schema: {
        type: 'object' as const,
        properties: {
          form: { type: 'string', enum: formNames, description: `One of: ${formNames.join(', ')}` },
          fields: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              description: { type: 'string' },
              name: { type: 'string' },
            },
          },
        },
        required: ['form', 'fields'],
      },
    })
  }
  return tools
}

export function buildSystemPrompt(context: AiContext): string {
  return [
    'You are an AI assistant embedded in "Coronel Planner", a product management app (Products contain Epics, Epics contain User Stories, Stories contain Tasks). The user is viewing one page and chats with you about the element on screen.',
    '',
    `Current page context as JSON (entity on screen, its children, and the live form states):`,
    JSON.stringify({ kind: context.kind, entity: context.entity, children: context.children, forms: context.forms }),
    '',
    'Use the tools to act:',
    '- update_entity: edit title/description/status of the entity on screen or one of its children (ids are in the context).',
    '- create_story: add a user story to an epic (defaults to the epic on screen).',
    '- create_task: add a task to a story (defaults to the story on screen).',
    '- fill_form: type into a visible form so the user can review and submit it themselves.',
    '',
    'Rules: prefer tools over merely describing changes. Valid statuses: backlog, todo, in_progress, finished, done, cancelled. When asked to "fill"/"draft"/"prepare" something, use fill_form; when asked to add/create/edit directly, use the data tools. Keep replies short and say what you changed.',
  ].join('\n')
}

export function executeTool(name: string, input: Record<string, any>, context: AiContext, actions: AiActions): string {
  try {
    switch (name) {
      case 'update_entity': {
        const collection = input.collection
        if (!EDITABLE_COLLECTIONS.includes(collection)) {
          return JSON.stringify({ error: 'collection must be one of: epics, stories, tasks' })
        }
        if (typeof input.id !== 'string' || !getItem(collection, input.id)) {
          return JSON.stringify({ error: `${collection} with id "${input.id}" not found` })
        }
        const fields: Record<string, any> = {}
        for (const key of ['title', 'description', 'status'] as const) {
          if (input[key] !== undefined) fields[key] = input[key]
        }
        const updated = updateItem(collection, input.id, fields)
        actions.dataChanges.push(`Updated ${collection.replace(/s$/, '')} "${updated!.title}"`)
        return JSON.stringify({ ok: true, entity: updated })
      }
      case 'create_story': {
        const epicId = input.epic_id || (context.kind === 'epic' ? context.entity?.id : null)
        if (!epicId || !getItem('epics', epicId)) {
          return JSON.stringify({ error: 'epic_id is required and must reference an existing epic' })
        }
        const story = createItem('stories', { epicId, title: input.title, description: input.description ?? '' })
        actions.dataChanges.push(`Created story "${story.title}"`)
        return JSON.stringify({ ok: true, story })
      }
      case 'create_task': {
        const storyId = input.story_id || (context.kind === 'story' ? context.entity?.id : null)
        if (!storyId || !getItem('stories', storyId)) {
          return JSON.stringify({ error: 'story_id is required and must reference an existing story' })
        }
        const task = createItem('tasks', { storyId, title: input.title, description: input.description ?? '' })
        actions.dataChanges.push(`Created task "${task.title}"`)
        return JSON.stringify({ ok: true, task })
      }
      case 'fill_form': {
        const available = Object.keys(context.forms ?? {})
        if (!available.includes(input.form)) {
          return JSON.stringify({ error: `Unknown form "${input.form}". Available forms: ${available.join(', ') || 'none'}` })
        }
        const fields = input.fields && typeof input.fields === 'object' ? input.fields : {}
        actions.formUpdates.push({ form: input.form, fields })
        return JSON.stringify({ ok: true, note: `Form "${input.form}" filled on screen for the user to review` })
      }
      default:
        return JSON.stringify({ error: `Unknown tool: ${name}` })
    }
  }
  catch (error: any) {
    return JSON.stringify({ error: error?.statusMessage || error?.message || String(error) })
  }
}
