#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { registerCommentTools } from './comments.ts'

const BASE_URL = process.env.PLANNER_BASE_URL ?? 'http://localhost:3000'

const STATUSES = ['backlog', 'todo', 'in_progress', 'finished', 'done', 'cancelled'] as const
const statusSchema = z.enum(STATUSES)

interface EntityDef {
  collection: string
  plural: string
  noun: string
  idArg: string
  hasStatus: boolean
  parent?: { arg: string, query: string, noun: string, collection: string }
}

// The app stores top-level entries in a "products" collection; they are exposed
// here as "projects" and carry no status of their own.
const ENTITIES: Record<string, EntityDef> = {
  project: {
    collection: 'products',
    plural: 'projects',
    noun: 'project',
    idArg: 'projectId',
    hasStatus: false,
  },
  epic: {
    collection: 'epics',
    plural: 'epics',
    noun: 'epic',
    idArg: 'epicId',
    hasStatus: true,
    parent: { arg: 'projectId', query: 'productId', noun: 'project', collection: 'products' },
  },
  story: {
    collection: 'stories',
    plural: 'stories',
    noun: 'user story',
    idArg: 'storyId',
    hasStatus: true,
    parent: { arg: 'epicId', query: 'epicId', noun: 'epic', collection: 'epics' },
  },
  task: {
    collection: 'tasks',
    plural: 'tasks',
    noun: 'task',
    idArg: 'taskId',
    hasStatus: true,
    parent: { arg: 'storyId', query: 'storyId', noun: 'user story', collection: 'stories' },
  },
}

type Entity = EntityDef

async function api(path: string, init?: RequestInit): Promise<unknown> {
  let response: Response
  try {
    // Every write through this proxy is agent-caused; the planner tags the
    // resulting MQTT events so the event-driven agent can ignore its own
    // mutations instead of looping on them.
    response = await fetch(`${BASE_URL}/api${path}`, {
      ...init,
      headers: { ...init?.headers as Record<string, string>, 'x-planner-source': 'agent' },
    })
  }
  catch {
    throw new Error(`Cannot reach the planner API at ${BASE_URL}. Start the app with \`npm run dev\`, or set PLANNER_BASE_URL.`)
  }
  const body = await response.json().catch(() => null) as any
  if (!response.ok) {
    throw new Error(body?.statusMessage ?? `Planner API returned ${response.status} for ${path}`)
  }
  return body
}

function json(data: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(data) }] }
}

function listDescription(entity: Entity): string {
  const filters: string[] = []
  if (entity.parent) filters.push(entity.parent.noun)
  if (entity.hasStatus) filters.push('status')
  const suffix = filters.length ? `, optionally filtered by ${filters.join(' or ')}` : ''
  return `List ${entity.plural}${suffix}. Returns JSON.`
}

const server = new McpServer({ name: 'coronel-planner', version: '1.0.0' })

for (const [slug, entity] of Object.entries(ENTITIES)) {
  const listSchema: Record<string, z.ZodTypeAny> = {}
  if (entity.parent) {
    listSchema[entity.parent.arg] = z.string().optional()
      .describe(`Only list ${entity.plural} belonging to this ${entity.parent.noun} id`)
  }
  if (entity.hasStatus) {
    listSchema.status = statusSchema.optional().describe('Only list items with this status')
  }

  server.registerTool(`list_${entity.plural}`, {
    title: `List ${entity.plural}`,
    description: listDescription(entity),
    inputSchema: Object.keys(listSchema).length > 0 ? listSchema : undefined,
    annotations: { readOnlyHint: true },
  }, async (args: Record<string, string | undefined> = {}) => {
    const query = new URLSearchParams()
    if (entity.parent && args[entity.parent.arg]) {
      query.set(entity.parent.query, args[entity.parent.arg]!)
    }
    if (entity.hasStatus && args.status) {
      query.set('status', args.status)
    }
    const suffix = query.toString()
    return json(await api(`/${entity.collection}${suffix ? `?${suffix}` : ''}`))
  })

  server.registerTool(`get_${slug}`, {
    title: `Get ${entity.noun}`,
    description: `Get a single ${entity.noun} by id. Returns JSON.`,
    inputSchema: {
      [entity.idArg]: z.string().describe(`Id of the ${entity.noun}`),
    },
    annotations: { readOnlyHint: true },
  }, async (args: Record<string, string>) => {
    return json(await api(`/${entity.collection}/${encodeURIComponent(args[entity.idArg])}`))
  })

  if (entity.parent) {
    const parent = entity.parent
    server.registerTool(`create_${slug}`, {
      title: `Create ${entity.noun}`,
      description: `Create a ${entity.noun} under an existing ${parent.noun}. Defaults to status "backlog". Returns the created ${entity.noun} as JSON.`,
      inputSchema: {
        [parent.arg]: z.string().describe(`Id of the ${parent.noun} to create this ${entity.noun} under`),
        title: z.string().min(1).describe(`Title of the new ${entity.noun}`),
        description: z.string().optional().describe('Optional description, for example acceptance criteria'),
        status: statusSchema.optional().describe('Optional initial status; the API defaults to backlog'),
        ...(entity.collection === 'tasks'
          ? {
              applicationId: z.string().optional().describe('Application the task modifies; defaults to the story application'),
              moduleId: z.string().optional().describe('Optional module within the application'),
              componentId: z.string().optional().describe('Optional component within the module'),
            }
          : {}),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    }, async (args: Record<string, any>) => {
      const parentId = args[parent.arg]
      // The REST API only checks that required fields are non-empty, so it will
      // happily store a dangling parent id and orphan the new record.
      try {
        await api(`/${parent.collection}/${encodeURIComponent(parentId)}`)
      }
      catch {
        throw new Error(`No ${parent.noun} with id "${parentId}"`)
      }
      const body: Record<string, unknown> = { [parent.query]: parentId, title: args.title }
      if (args.description !== undefined) body.description = args.description
      if (args.status !== undefined) body.status = args.status
      if (entity.collection === 'tasks') {
        for (const field of ['applicationId', 'moduleId', 'componentId']) {
          if (args[field] !== undefined) body[field] = args[field]
        }
        if (body.applicationId === undefined) {
          const parentStory = await api(`/stories/${encodeURIComponent(parentId)}`) as any
          if (parentStory?.applicationId) body.applicationId = parentStory.applicationId
        }
      }
      return json(await api(`/${entity.collection}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }))
    })
  }

  if (!entity.hasStatus) continue

  server.registerTool(`update_${slug}`, {
    title: `Update ${entity.noun}`,
    description: `Update the title, description and/or status of the specified ${entity.noun}. At least one field is required. Returns the updated ${entity.noun} as JSON.`,
    inputSchema: {
      [entity.idArg]: z.string().describe(`Id of the ${entity.noun} to update`),
      title: z.string().min(1).optional().describe('New title'),
      description: z.string().optional().describe('New description'),
      status: statusSchema.optional().describe('New status'),
      ...(entity.collection === 'tasks'
        ? {
            applicationId: z.string().optional().describe('Application the task modifies'),
            moduleId: z.string().optional().describe('Optional module within the application'),
            componentId: z.string().optional().describe('Optional component within the module'),
          }
        : {}),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  }, async (args: Record<string, any>) => {
    const body: Record<string, unknown> = {}
    const fields = entity.collection === 'tasks'
      ? ['title', 'description', 'status', 'applicationId', 'moduleId', 'componentId']
      : ['title', 'description', 'status']
    for (const field of fields) {
      if (args[field] !== undefined) body[field] = args[field]
    }
    if (Object.keys(body).length === 0) {
      throw new Error(`At least one of ${fields.join(', ')} is required`)
    }
    return json(await api(`/${entity.collection}/${encodeURIComponent(args[entity.idArg])}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }))
  })

  server.registerTool(`set_${slug}_status`, {
    title: `Set ${entity.noun} status`,
    description: `Update the status of the specified ${entity.noun}. Valid statuses: ${STATUSES.join(', ')}. Returns the updated ${entity.noun} as JSON.`,
    inputSchema: {
      [entity.idArg]: z.string().describe(`Id of the ${entity.noun} to update`),
      status: statusSchema.describe('New status'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  }, async (args: Record<string, string>) => {
    return json(await api(`/${entity.collection}/${encodeURIComponent(args[entity.idArg])}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: args.status }),
    }))
  })
}

registerCommentTools(server, api)

const transport = new StdioServerTransport()
await server.connect(transport)
console.error(`coronel-planner MCP server listening on stdio, proxying ${BASE_URL}`)
