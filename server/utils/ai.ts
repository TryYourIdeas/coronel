import Anthropic from '@anthropic-ai/sdk'
import { STATUSES, createItem, getItem, updateItem } from './store'
import { composeAiChatPrompt, loadAiChatBody } from './ai-chat-prompt'

export interface AiContext {
  kind: 'product' | 'epic' | 'story'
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
      name: 'create_epic',
      description: 'Create a new epic under a product. product_id defaults to the product on screen.',
      input_schema: {
        type: 'object' as const,
        properties: {
          product_id: { type: 'string' },
          title: { type: 'string' },
          description: { type: 'string' },
        },
        required: ['title'],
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

export function buildSystemPrompt(context: AiContext, toolNames: string[]): string {
  // Identity and rules come from the editable ai-chat AFM definition
  // (with an embedded fallback); page context, tool names and statuses are
  // always generated from live state.
  return composeAiChatPrompt(context, toolNames, loadAiChatBody(), STATUSES)
}

export async function executeTool(name: string, input: Record<string, any>, context: AiContext, actions: AiActions): Promise<string> {
  try {
    switch (name) {
      case 'update_entity': {
        const collection = input.collection
        if (!EDITABLE_COLLECTIONS.includes(collection)) {
          return JSON.stringify({ error: 'collection must be one of: epics, stories, tasks' })
        }
        if (typeof input.id !== 'string' || !(await getItem(collection, input.id))) {
          return JSON.stringify({ error: `${collection} with id "${input.id}" not found` })
        }
        const fields: Record<string, any> = {}
        for (const key of ['title', 'description', 'status'] as const) {
          if (input[key] !== undefined) fields[key] = input[key]
        }
        const updated = await updateItem(collection, input.id, fields)
        actions.dataChanges.push(`Updated ${collection.replace(/s$/, '')} "${updated!.title}"`)
        return JSON.stringify({ ok: true, entity: updated })
      }
      case 'create_epic': {
        const title = typeof input.title === 'string' ? input.title.trim() : ''
        if (!title) {
          return JSON.stringify({ error: 'title is required' })
        }
        const productId = input.product_id || (context.kind === 'product' ? context.entity?.id : null)
        if (!productId) {
          return JSON.stringify({ error: 'product_id is required when not on a product page' })
        }
        if (!(await getItem('products', productId))) {
          return JSON.stringify({ error: `product_id must reference an existing product ("${productId}" not found)` })
        }
        const epic = await createItem('epics', { productId, title, description: input.description ?? '' })
        actions.dataChanges.push(`Created epic "${epic.title}"`)
        return JSON.stringify({ ok: true, epic })
      }
      case 'create_story': {
        const epicId = input.epic_id || (context.kind === 'epic' ? context.entity?.id : null)
        if (!epicId || !(await getItem('epics', epicId))) {
          return JSON.stringify({ error: 'epic_id is required and must reference an existing epic' })
        }
        const story = await createItem('stories', { epicId, title: input.title, description: input.description ?? '' })
        actions.dataChanges.push(`Created story "${story.title}"`)
        return JSON.stringify({ ok: true, story })
      }
      case 'create_task': {
        const storyId = input.story_id || (context.kind === 'story' ? context.entity?.id : null)
        if (!storyId || !(await getItem('stories', storyId))) {
          return JSON.stringify({ error: 'story_id is required and must reference an existing story' })
        }
        const parentStory = await getItem('stories', storyId)
        const applicationId = input.application_id || parentStory.applicationId
        if (!applicationId) {
          return JSON.stringify({ error: 'The story has no application; assign one before creating tasks' })
        }
        const task = await createItem('tasks', {
          storyId,
          applicationId,
          title: input.title,
          description: input.description ?? '',
        })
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
