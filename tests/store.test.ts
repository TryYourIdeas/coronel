import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const publishEvent = vi.fn()
vi.mock('../server/utils/events', () => ({
  publishEvent: (...args: unknown[]) => publishEvent(...args),
}))

let store: typeof import('../server/utils/store')

function expectHttpError(fn: () => unknown, statusCode: number) {
  try {
    fn()
    expect.unreachable('expected an error')
  }
  catch (err: any) {
    expect(err.statusCode).toBe(statusCode)
  }
}

beforeEach(async () => {
  vi.clearAllMocks()
  process.env.DATA_FILE = join(mkdtempSync(join(tmpdir(), 'planner-store-')), 'db.json')
  vi.resetModules()
  store = await import('../server/utils/store')
})

describe('createItem', () => {
  it('creates an item with id, createdAt and default status, and persists it', () => {
    const task = store.createItem('tasks', { storyId: 's1', title: 'Write tests' })

    expect(task.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
    expect(task.status).toBe('backlog')
    expect(task.createdAt).toBeTruthy()
    expect(store.getItem('tasks', task.id)).toEqual(task)

    const onDisk = JSON.parse(readFileSync(process.env.DATA_FILE!, 'utf8'))
    expect(onDisk.tasks).toHaveLength(1)
    expect(onDisk.tasks[0].title).toBe('Write tests')
  })

  it('drops fields outside the collection allow-list', () => {
    const task = store.createItem('tasks', { storyId: 's1', title: 'T', bogus: 'x', status: 'done' })
    expect((task as any).bogus).toBeUndefined()
    expect(task.status).toBe('done')
  })

  it('defaults story documentIds to an empty array', () => {
    const story = store.createItem('stories', { epicId: 'e1', title: 'S' })
    expect(story.documentIds).toEqual([])
  })

  it('rejects a missing required field with 400', () => {
    expectHttpError(() => store.createItem('tasks', { storyId: 's1' }), 400)
  })

  it('rejects a blank required field with 400', () => {
    expectHttpError(() => store.createItem('tasks', { storyId: 's1', title: '   ' }), 400)
  })

  it('rejects an invalid status with 400', () => {
    expectHttpError(() => store.createItem('tasks', { storyId: 's1', title: 'T', status: 'nope' }), 400)
  })

  it('publishes a created event', () => {
    const task = store.createItem('tasks', { storyId: 's1', title: 'T' })
    expect(publishEvent).toHaveBeenCalledWith('tasks', 'created', task)
  })
})

describe('updateItem', () => {
  it('updates allow-listed fields, stamps updatedAt and publishes a changes diff', () => {
    const task = store.createItem('tasks', { storyId: 's1', title: 'before' })
    publishEvent.mockClear()

    const updated = store.updateItem('tasks', task.id, { title: 'after', bogus: 'ignored' })

    expect(updated!.title).toBe('after')
    expect((updated as any).bogus).toBeUndefined()
    expect(updated!.updatedAt).toBeTruthy()
    expect(publishEvent).toHaveBeenCalledWith(
      'tasks',
      'updated',
      expect.objectContaining({ title: 'after' }),
      { title: { from: 'before', to: 'after' } },
    )
  })

  it('publishes an empty diff when nothing actually changed', () => {
    const task = store.createItem('tasks', { storyId: 's1', title: 'same' })
    publishEvent.mockClear()

    store.updateItem('tasks', task.id, { title: 'same' })

    expect(publishEvent.mock.calls[0][3]).toEqual({})
  })

  it('returns undefined for an unknown id', () => {
    expect(store.updateItem('tasks', 'missing', { title: 'x' })).toBeUndefined()
  })

  it('rejects an invalid status with 400', () => {
    const task = store.createItem('tasks', { storyId: 's1', title: 'T' })
    expectHttpError(() => store.updateItem('tasks', task.id, { status: 'nope' }), 400)
  })
})

describe('deleteItem', () => {
  it('cascades through the whole ownership hierarchy', () => {
    const product = store.createItem('products', { name: 'P' })
    const application = store.createItem('applications', { productId: product.id, name: 'A' })
    const module_ = store.createItem('modules', { applicationId: application.id, name: 'M' })
    const component = store.createItem('components', { moduleId: module_.id, name: 'C' })
    const epic = store.createItem('epics', { productId: product.id, title: 'E' })
    const story = store.createItem('stories', { epicId: epic.id, title: 'S' })
    const task = store.createItem('tasks', { storyId: story.id, title: 'T' })

    expect(store.deleteItem('products', product.id)).toBe(true)

    for (const [collection, id] of [
      ['applications', application.id],
      ['modules', module_.id],
      ['components', component.id],
      ['epics', epic.id],
      ['stories', story.id],
      ['tasks', task.id],
    ] as const) {
      expect(store.getItem(collection, id), `${collection} should be gone`).toBeUndefined()
    }
  })

  it('returns false for an unknown id', () => {
    expect(store.deleteItem('tasks', 'missing')).toBe(false)
  })
})

describe('comments collection', () => {
  it('creates a comment with id and createdAt, and persists it', () => {
    const comment = store.createItem('comments', {
      entityType: 'epic',
      entityId: 'e1',
      author: 'Ana',
      text: 'Looks good',
    })

    expect(comment.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
    expect(comment.createdAt).toBeTruthy()
    expect(store.getItem('comments', comment.id)).toEqual(comment)

    const onDisk = JSON.parse(readFileSync(process.env.DATA_FILE!, 'utf8'))
    expect(onDisk.comments).toHaveLength(1)
    expect(onDisk.comments[0].text).toBe('Looks good')
  })

  it('rejects each missing required field with 400', () => {
    const base = { entityType: 'story', entityId: 's1', author: 'Ana', text: 'Hi' }
    for (const field of ['entityType', 'entityId', 'author', 'text'] as const) {
      const data = { ...base }
      delete data[field]
      expectHttpError(() => store.createItem('comments', data), 400)
    }
  })

  it('rejects a blank text with 400', () => {
    expectHttpError(
      () => store.createItem('comments', { entityType: 'task', entityId: 't1', author: 'Ana', text: '   ' }),
      400,
    )
  })

  it('rejects an unknown entityType with 400', () => {
    expectHttpError(
      () => store.createItem('comments', { entityType: 'product', entityId: 'p1', author: 'Ana', text: 'Hi' }),
      400,
    )
  })

  it('rejects an invalid entityType on update with 400', () => {
    const comment = store.createItem('comments', { entityType: 'epic', entityId: 'e1', author: 'Ana', text: 'Hi' })
    expectHttpError(() => store.updateItem('comments', comment.id, { entityType: 'nope' }), 400)
  })

  it('lists comments filtered by entityType and entityId', () => {
    store.createItem('comments', { entityType: 'epic', entityId: 'e1', author: 'A', text: '1' })
    store.createItem('comments', { entityType: 'epic', entityId: 'e1', author: 'B', text: '2' })
    store.createItem('comments', { entityType: 'story', entityId: 's1', author: 'A', text: '3' })

    expect(store.listItems('comments', { entityType: 'epic', entityId: 'e1' })).toHaveLength(2)
    expect(store.listItems('comments', { entityType: 'story', entityId: 's1' })).toHaveLength(1)
    expect(store.listItems('comments')).toHaveLength(3)
  })

  it('cascades comment deletion when the commented entity is deleted', () => {
    const product = store.createItem('products', { name: 'P' })
    const epic = store.createItem('epics', { productId: product.id, title: 'E' })
    const story = store.createItem('stories', { epicId: epic.id, title: 'S' })
    const task = store.createItem('tasks', { storyId: story.id, title: 'T' })
    const epicComment = store.createItem('comments', { entityType: 'epic', entityId: epic.id, author: 'A', text: 'e' })
    const storyComment = store.createItem('comments', { entityType: 'story', entityId: story.id, author: 'A', text: 's' })
    const taskComment = store.createItem('comments', { entityType: 'task', entityId: task.id, author: 'A', text: 't' })
    const otherComment = store.createItem('comments', { entityType: 'task', entityId: 'other-task', author: 'A', text: 'o' })

    expect(store.deleteItem('epics', epic.id)).toBe(true)

    expect(store.getItem('comments', epicComment.id), 'epic comment should be gone').toBeUndefined()
    expect(store.getItem('comments', storyComment.id), 'story comment should be gone').toBeUndefined()
    expect(store.getItem('comments', taskComment.id), 'task comment should be gone').toBeUndefined()
    expect(store.getItem('comments', otherComment.id), 'unrelated comment should survive').toBeDefined()
  })
})

describe('listItems', () => {
  it('filters by exact field match', () => {
    store.createItem('stories', { epicId: 'e1', title: 'S1' })
    store.createItem('stories', { epicId: 'e2', title: 'S2' })
    store.createItem('stories', { epicId: 'e1', title: 'S3', status: 'todo' })

    expect(store.listItems('stories', { epicId: 'e1' })).toHaveLength(2)
    expect(store.listItems('stories', { epicId: 'e1', status: 'todo' })).toHaveLength(1)
    expect(store.listItems('stories')).toHaveLength(3)
  })
})
