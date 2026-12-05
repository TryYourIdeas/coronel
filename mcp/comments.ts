import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'

export const COMMENT_ENTITY_TYPES = ['epic', 'story', 'task'] as const

const COLLECTIONS: Record<(typeof COMMENT_ENTITY_TYPES)[number], string> = {
  epic: 'epics',
  story: 'stories',
  task: 'tasks',
}

export type ApiFetch = (path: string, init?: RequestInit) => Promise<unknown>

function json(data: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(data) }] }
}

export function registerCommentTools(server: McpServer, api: ApiFetch) {
  server.registerTool('read_comments', {
    title: 'Read comments',
    description: 'List the comments (date, author, text) on an epic, user story or task. Returns JSON, oldest first.',
    inputSchema: {
      entity_type: z.enum(COMMENT_ENTITY_TYPES).describe('Type of the commented entity'),
      entity_id: z.string().describe('Id of the epic, story or task'),
    },
    annotations: { readOnlyHint: true },
  }, async (args: { entity_type: (typeof COMMENT_ENTITY_TYPES)[number], entity_id: string }) => {
    const query = new URLSearchParams({ entityType: args.entity_type, entityId: args.entity_id })
    return json(await api(`/comments?${query}`))
  })

  server.registerTool('add_comment', {
    title: 'Add comment',
    description: 'Add a comment to an epic, user story or task. The server records the timestamp. Returns the created comment as JSON.',
    inputSchema: {
      entity_type: z.enum(COMMENT_ENTITY_TYPES).describe('Type of the entity to comment on'),
      entity_id: z.string().describe('Id of the epic, story or task'),
      author: z.string().min(1).describe('Author of the comment'),
      text: z.string().min(1).describe('Comment text'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  }, async (args: { entity_type: (typeof COMMENT_ENTITY_TYPES)[number], entity_id: string, author: string, text: string }) => {
    // The REST API only checks that required fields are non-empty, so it will
    // happily store a dangling entity id and orphan the comment.
    try {
      await api(`/${COLLECTIONS[args.entity_type]}/${encodeURIComponent(args.entity_id)}`)
    }
    catch {
      throw new Error(`No ${args.entity_type} with id "${args.entity_id}"`)
    }
    return json(await api('/comments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        entityType: args.entity_type,
        entityId: args.entity_id,
        author: args.author,
        text: args.text,
      }),
    }))
  })
}
