import { beforeEach, describe, expect, it, vi } from 'vitest'
import { registerCommentTools } from '../mcp/comments.ts'

interface RegisteredTool {
  config: Record<string, any>
  handler: (args: Record<string, any>) => Promise<any>
}

function fakeServer() {
  const tools = new Map<string, RegisteredTool>()
  return {
    tools,
    registerTool(name: string, config: Record<string, any>, handler: RegisteredTool['handler']) {
      tools.set(name, { config, handler })
    },
  }
}

function jsonPayload(result: any) {
  return JSON.parse(result.content[0].text)
}

let server: ReturnType<typeof fakeServer>
let api: ReturnType<typeof vi.fn>

beforeEach(() => {
  server = fakeServer()
  api = vi.fn(async () => ({}))
  registerCommentTools(server as any, api as any)
})

describe('tool registration', () => {
  it('registers read_comments and add_comment', () => {
    expect(server.tools.has('read_comments')).toBe(true)
    expect(server.tools.has('add_comment')).toBe(true)
  })

  it('marks read_comments read-only and add_comment a non-destructive write', () => {
    expect(server.tools.get('read_comments')!.config.annotations).toMatchObject({ readOnlyHint: true })
    expect(server.tools.get('add_comment')!.config.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
    })
  })
})

describe('read_comments', () => {
  it('lists comments for an entity through the REST API', async () => {
    const comments = [{ id: 'c1', entityType: 'epic', entityId: 'e1', author: 'Ana', text: 'Hi' }]
    api.mockResolvedValueOnce(comments)

    const result = await server.tools.get('read_comments')!.handler({ entity_type: 'epic', entity_id: 'e1' })

    expect(api).toHaveBeenCalledWith('/comments?entityType=epic&entityId=e1')
    expect(jsonPayload(result)).toEqual(comments)
  })

  it('URL-encodes the entity id', async () => {
    await server.tools.get('read_comments')!.handler({ entity_type: 'task', entity_id: 'a b/c' })
    expect(api).toHaveBeenCalledWith('/comments?entityType=task&entityId=a+b%2Fc')
  })
})

describe('add_comment', () => {
  it('checks the entity exists, then creates the comment', async () => {
    const created = { id: 'c2', entityType: 'story', entityId: 's1', author: 'Bo', text: 'Nice', createdAt: '2026-12-05T00:00:00.000Z' }
    api
      .mockResolvedValueOnce({ id: 's1' })
      .mockResolvedValueOnce(created)

    const result = await server.tools.get('add_comment')!.handler({
      entity_type: 'story',
      entity_id: 's1',
      author: 'Bo',
      text: 'Nice',
    })

    expect(api).toHaveBeenNthCalledWith(1, '/stories/s1')
    expect(api).toHaveBeenNthCalledWith(2, '/comments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entityType: 'story', entityId: 's1', author: 'Bo', text: 'Nice' }),
    })
    expect(jsonPayload(result)).toEqual(created)
  })

  it('maps task to the tasks collection for the existence check', async () => {
    await server.tools.get('add_comment')!.handler({
      entity_type: 'task',
      entity_id: 't1',
      author: 'Bo',
      text: 'x',
    })
    expect(api).toHaveBeenNthCalledWith(1, '/tasks/t1')
  })

  it('rejects a comment on a nonexistent entity', async () => {
    api.mockRejectedValueOnce(new Error('Planner API returned 404 for /epics/missing'))

    await expect(
      server.tools.get('add_comment')!.handler({
        entity_type: 'epic',
        entity_id: 'missing',
        author: 'Bo',
        text: 'x',
      }),
    ).rejects.toThrow('No epic with id "missing"')
    expect(api).toHaveBeenCalledTimes(1)
  })
})
