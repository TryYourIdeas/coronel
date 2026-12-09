import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { DESCRIPTION_MAX_LENGTH } from '../shared/validation'
import { createTestDb, IDS } from './helpers/pglite'
import * as schema from '../server/db/schema'
import * as store from '../server/utils/store'

const publishEvent = vi.fn()
vi.mock('../server/utils/events', () => ({
  publishEvent: (...args: unknown[]) => publishEvent(...args),
}))

const P1 = IDS.product
const APP = IDS.application

let testDb: Awaited<ReturnType<typeof createTestDb>>

async function expectHttpError(fn: () => Promise<unknown>, statusCode: number) {
  try {
    await fn()
    expect.unreachable('expected an error')
  }
  catch (err: any) {
    expect(err.statusCode).toBe(statusCode)
  }
}

async function seedProduct(id = P1, name = 'Fixture Product') {
  await testDb.db.insert(schema.products).values({ id, name }).onConflictDoNothing()
}

async function seedApplication(id = APP, productId = P1, name = 'Fixture App') {
  await testDb.db.insert(schema.applications).values({ id, productId, name }).onConflictDoNothing()
}

async function seedEpic(id = IDS.epic, productId = P1, title = 'Fixture Epic') {
  await testDb.db.insert(schema.epics).values({ id, productId, title }).onConflictDoNothing()
}

async function seedStory(id = IDS.story, epicId = IDS.epic, title = 'Fixture Story') {
  await seedEpic(epicId)
  await testDb.db.insert(schema.stories).values({ id, epicId, title }).onConflictDoNothing()
}

beforeAll(async () => {
  testDb = await createTestDb()
})

afterAll(async () => {
  await testDb.close()
})

beforeEach(async () => {
  vi.clearAllMocks()
  await testDb.reset()
  await seedProduct()
  await seedApplication()
})

describe('createItem', () => {
  it('creates an item with id, createdAt and default status, and persists it', async () => {
    await seedStory()
    const task = await store.createItem('tasks', { applicationId: APP, storyId: IDS.story, title: 'Write tests' })

    expect(task.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
    expect(task.status).toBe('backlog')
    expect(task.createdAt).toBeTruthy()
    expect(await store.getItem('tasks', task.id)).toEqual(task)

    const tasks = await store.listItems('tasks')
    expect(tasks).toHaveLength(1)
    expect(tasks[0].title).toBe('Write tests')
  })

  it('drops fields outside the collection allow-list', async () => {
    await seedStory()
    const task = await store.createItem('tasks', { applicationId: APP, storyId: IDS.story, title: 'T', bogus: 'x', status: 'done' })
    expect((task as any).bogus).toBeUndefined()
    expect(task.status).toBe('done')
  })

  it('defaults story documentIds to an empty array', async () => {
    await seedEpic()
    const story = await store.createItem('stories', { epicId: IDS.epic, title: 'S' })
    expect(story.documentIds).toEqual([])
  })

  it('rejects a missing required field with 400', async () => {
    await expectHttpError(() => store.createItem('tasks', { applicationId: APP, storyId: IDS.story }), 400)
  })

  it('rejects a blank required field with 400', async () => {
    await expectHttpError(
      () => store.createItem('tasks', { applicationId: APP, storyId: IDS.story, title: '   ' }),
      400,
    )
  })

  it('rejects an invalid status with 400', async () => {
    await expectHttpError(
      () => store.createItem('tasks', { applicationId: APP, storyId: IDS.story, title: 'T', status: 'nope' }),
      400,
    )
  })

  it('publishes a created event', async () => {
    await seedStory()
    const task = await store.createItem('tasks', { applicationId: APP, storyId: IDS.story, title: 'T' })
    expect(publishEvent).toHaveBeenCalledWith('tasks', 'created', task)
  })
})

describe('updateItem', () => {
  it('updates allow-listed fields, stamps updatedAt and publishes a changes diff', async () => {
    await seedStory()
    const task = await store.createItem('tasks', { applicationId: APP, storyId: IDS.story, title: 'before' })
    publishEvent.mockClear()

    const updated = await store.updateItem('tasks', task.id, { title: 'after', bogus: 'ignored' })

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

  it('publishes an empty diff when nothing actually changed', async () => {
    await seedStory()
    const task = await store.createItem('tasks', { applicationId: APP, storyId: IDS.story, title: 'same' })
    publishEvent.mockClear()

    await store.updateItem('tasks', task.id, { title: 'same' })

    expect(publishEvent.mock.calls[0][3]).toEqual({})
  })

  it('returns undefined for an unknown id', async () => {
    expect(await store.updateItem('tasks', 'missing', { title: 'x' })).toBeUndefined()
  })

  it('rejects an invalid status with 400', async () => {
    await seedStory()
    const task = await store.createItem('tasks', { applicationId: APP, storyId: IDS.story, title: 'T' })
    await expectHttpError(() => store.updateItem('tasks', task.id, { status: 'nope' }), 400)
  })
})

describe('epic description editing', () => {
  it('persists a changed description, stamps updatedAt and publishes the diff', async () => {
    const epic = await store.createItem('epics', { productId: P1, title: 'E', description: 'before' })
    publishEvent.mockClear()
    await new Promise(resolve => setTimeout(resolve, 5))

    const updated = await store.updateItem('epics', epic.id, { description: 'after' })

    expect(updated!.description).toBe('after')
    expect((await store.getItem('epics', epic.id))!.description).toBe('after')
    expect(typeof updated!.updatedAt).toBe('string')
    expect(updated!.updatedAt > epic.createdAt).toBe(true)
    expect(publishEvent).toHaveBeenCalledWith(
      'epics',
      'updated',
      expect.objectContaining({ description: 'after' }),
      { description: { from: 'before', to: 'after' } },
    )
  })

  it('refreshes updatedAt on every successful save', async () => {
    const epic = await store.createItem('epics', { productId: P1, title: 'E', description: 'one' })
    const first = (await store.updateItem('epics', epic.id, { description: 'two' }))!.updatedAt as string
    await new Promise(resolve => setTimeout(resolve, 5))
    const second = (await store.updateItem('epics', epic.id, { description: 'three' }))!.updatedAt as string
    expect(second > first).toBe(true)
  })

  it('accepts a description of exactly the maximum length', async () => {
    const epic = await store.createItem('epics', {
      productId: P1,
      title: 'E',
      description: 'a'.repeat(DESCRIPTION_MAX_LENGTH),
    })
    expect(epic.description).toHaveLength(DESCRIPTION_MAX_LENGTH)
  })

  it('rejects an over-long description on update with 400 and leaves the epic untouched', async () => {
    const epic = await store.createItem('epics', { productId: P1, title: 'E', description: 'kept' })
    publishEvent.mockClear()

    await expectHttpError(
      () => store.updateItem('epics', epic.id, { description: 'a'.repeat(DESCRIPTION_MAX_LENGTH + 1) }),
      400,
    )

    expect((await store.getItem('epics', epic.id))!.description).toBe('kept')
    expect(publishEvent).not.toHaveBeenCalled()
  })

  it('rejects an over-long description on create with 400', async () => {
    await expectHttpError(
      () => store.createItem('epics', { productId: P1, title: 'E', description: 'a'.repeat(DESCRIPTION_MAX_LENGTH + 1) }),
      400,
    )
    expect(await store.listItems('epics')).toHaveLength(0)
  })

  it('applies the same limit to other collections that carry a description', async () => {
    await seedEpic()
    const story = await store.createItem('stories', { epicId: IDS.epic, title: 'S', description: 'kept' })
    await expectHttpError(
      () => store.updateItem('stories', story.id, { description: 'a'.repeat(DESCRIPTION_MAX_LENGTH + 1) }),
      400,
    )
    expect((await store.getItem('stories', story.id))!.description).toBe('kept')
  })
})

describe('deleteItem', () => {
  it('cascades through the whole ownership hierarchy', async () => {
    const product = await store.createItem('products', { name: 'P' })
    const application = await store.createItem('applications', { productId: product.id, name: 'A' })
    const module_ = await store.createItem('modules', { applicationId: application.id, name: 'M' })
    const component = await store.createItem('components', { moduleId: module_.id, name: 'C' })
    const epic = await store.createItem('epics', { productId: product.id, title: 'E' })
    const story = await store.createItem('stories', { epicId: epic.id, title: 'S' })
    const task = await store.createItem('tasks', { applicationId: APP, storyId: story.id, title: 'T' })

    expect(await store.deleteItem('products', product.id)).toBe(true)

    for (const [collection, id] of [
      ['applications', application.id],
      ['modules', module_.id],
      ['components', component.id],
      ['epics', epic.id],
      ['stories', story.id],
      ['tasks', task.id],
    ] as const) {
      expect(await store.getItem(collection, id), `${collection} should be gone`).toBeUndefined()
    }
  })

  it('returns false for an unknown id', async () => {
    expect(await store.deleteItem('tasks', 'missing')).toBe(false)
  })
})

describe('comments collection', () => {
  it('creates a comment with id and createdAt, and persists it', async () => {
    await seedEpic()
    const comment = await store.createItem('comments', {
      entityType: 'epic',
      entityId: IDS.epic,
      author: 'Ana',
      text: 'Looks good',
    })

    expect(comment.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
    expect(comment.createdAt).toBeTruthy()
    expect(await store.getItem('comments', comment.id)).toEqual(comment)

    const comments = await store.listItems('comments')
    expect(comments).toHaveLength(1)
    expect(comments[0].text).toBe('Looks good')
  })

  it('rejects each missing required field with 400', async () => {
    const base: Record<string, string> = { entityType: 'story', entityId: IDS.story, author: 'Ana', text: 'Hi' }
    for (const field of ['entityType', 'entityId', 'author', 'text'] as const) {
      const data = { ...base }
      delete data[field]
      await expectHttpError(() => store.createItem('comments', data), 400)
    }
  })

  it('rejects a blank text with 400', async () => {
    await expectHttpError(
      () => store.createItem('comments', { entityType: 'task', entityId: IDS.task, author: 'Ana', text: '   ' }),
      400,
    )
  })

  it('rejects an unknown entityType with 400', async () => {
    await expectHttpError(
      () => store.createItem('comments', { entityType: 'product', entityId: P1, author: 'Ana', text: 'Hi' }),
      400,
    )
  })

  it('rejects an invalid entityType on update with 400', async () => {
    await seedEpic()
    const comment = await store.createItem('comments', { entityType: 'epic', entityId: IDS.epic, author: 'Ana', text: 'Hi' })
    await expectHttpError(() => store.updateItem('comments', comment.id, { entityType: 'nope' }), 400)
  })

  it('lists comments filtered by entityType and entityId', async () => {
    await seedEpic()
    await seedStory()
    await store.createItem('comments', { entityType: 'epic', entityId: IDS.epic, author: 'A', text: '1' })
    await store.createItem('comments', { entityType: 'epic', entityId: IDS.epic, author: 'B', text: '2' })
    await store.createItem('comments', { entityType: 'story', entityId: IDS.story, author: 'A', text: '3' })

    expect(await store.listItems('comments', { entityType: 'epic', entityId: IDS.epic })).toHaveLength(2)
    expect(await store.listItems('comments', { entityType: 'story', entityId: IDS.story })).toHaveLength(1)
    expect(await store.listItems('comments')).toHaveLength(3)
  })

  it('cascades comment deletion when the commented entity is deleted', async () => {
    const product = await store.createItem('products', { name: 'P' })
    const epic = await store.createItem('epics', { productId: product.id, title: 'E' })
    const story = await store.createItem('stories', { epicId: epic.id, title: 'S' })
    const task = await store.createItem('tasks', { applicationId: APP, storyId: story.id, title: 'T' })
    const epicComment = await store.createItem('comments', { entityType: 'epic', entityId: epic.id, author: 'A', text: 'e' })
    const storyComment = await store.createItem('comments', { entityType: 'story', entityId: story.id, author: 'A', text: 's' })
    const taskComment = await store.createItem('comments', { entityType: 'task', entityId: task.id, author: 'A', text: 't' })

    const otherProduct = await store.createItem('products', { name: 'P2' })
    const otherEpic = await store.createItem('epics', { productId: otherProduct.id, title: 'E2' })
    const otherStory = await store.createItem('stories', { epicId: otherEpic.id, title: 'S2' })
    const otherTask = await store.createItem('tasks', { applicationId: APP, storyId: otherStory.id, title: 'T2' })
    const otherComment = await store.createItem('comments', { entityType: 'task', entityId: otherTask.id, author: 'A', text: 'o' })

    expect(await store.deleteItem('epics', epic.id)).toBe(true)

    expect(await store.getItem('comments', epicComment.id), 'epic comment should be gone').toBeUndefined()
    expect(await store.getItem('comments', storyComment.id), 'story comment should be gone').toBeUndefined()
    expect(await store.getItem('comments', taskComment.id), 'task comment should be gone').toBeUndefined()
    expect(await store.getItem('comments', otherComment.id), 'unrelated comment should survive').toBeDefined()
  })
})

describe('sprints collection', () => {
  it('creates a sprint with derived endDate and inactive default', async () => {
    const sprint = await store.createItem('sprints', {
      goal: 'Ship comments',
      startDate: '2026-03-02',
      duration: 'one_week',
    })

    expect(sprint.id).toBeTruthy()
    expect(sprint.createdAt).toBeTruthy()
    expect(sprint.endDate).toBe('2026-03-08')
    expect(sprint.active).toBe(false)
  })

  it('ignores a client-sent endDate', async () => {
    const sprint = await store.createItem('sprints', {
      goal: 'G',
      startDate: '2026-03-02',
      duration: 'one_day',
      endDate: '2030-01-01',
    })
    expect(sprint.endDate).toBe('2026-03-02')
  })

  it.each([
    ['one_day', '2026-03-01'],
    ['one_week', '2026-03-07'],
    ['two_weeks', '2026-03-14'],
    ['three_weeks', '2026-03-21'],
    ['one_month', '2026-03-31'],
  ])('derives the endDate for %s', async (duration, expected) => {
    const sprint = await store.createItem('sprints', { goal: 'G', startDate: '2026-03-01', duration })
    expect(sprint.endDate).toBe(expected)
  })

  it('recomputes endDate when startDate or duration changes', async () => {
    const sprint = await store.createItem('sprints', { goal: 'G', startDate: '2026-03-01', duration: 'one_week' })
    expect(sprint.endDate).toBe('2026-03-07')

    expect((await store.updateItem('sprints', sprint.id, { duration: 'two_weeks' }))!.endDate).toBe('2026-03-14')
    expect((await store.updateItem('sprints', sprint.id, { startDate: '2026-04-01' }))!.endDate).toBe('2026-04-14')
    expect((await store.updateItem('sprints', sprint.id, { goal: 'Renamed' }))!.endDate).toBe('2026-04-14')
  })

  it('rejects each missing required field with 400', async () => {
    const base: Record<string, string> = { goal: 'G', startDate: '2026-03-01', duration: 'one_week' }
    for (const field of ['goal', 'startDate', 'duration'] as const) {
      const data = { ...base }
      delete data[field]
      await expectHttpError(() => store.createItem('sprints', data), 400)
    }
  })

  it('rejects an unknown duration with 400', async () => {
    await expectHttpError(
      () => store.createItem('sprints', { goal: 'G', startDate: '2026-03-01', duration: 'six_weeks' }),
      400,
    )
    const sprint = await store.createItem('sprints', { goal: 'G', startDate: '2026-03-01', duration: 'one_week' })
    await expectHttpError(() => store.updateItem('sprints', sprint.id, { duration: 'nope' }), 400)
  })

  it('rejects an invalid startDate with 400', async () => {
    await expectHttpError(
      () => store.createItem('sprints', { goal: 'G', startDate: 'March 1st', duration: 'one_week' }),
      400,
    )
    const sprint = await store.createItem('sprints', { goal: 'G', startDate: '2026-03-01', duration: 'one_week' })
    await expectHttpError(() => store.updateItem('sprints', sprint.id, { startDate: '2026-02-30' }), 400)
  })

  it('rejects a non-boolean active with 400', async () => {
    await expectHttpError(
      () => store.createItem('sprints', { goal: 'G', startDate: '2026-03-01', duration: 'one_week', active: 'yes' }),
      400,
    )
  })

  it('enforces a single active sprint on activation and creation', async () => {
    const first = await store.createItem('sprints', { goal: 'First', startDate: '2026-03-01', duration: 'one_week', active: true })
    const second = await store.createItem('sprints', { goal: 'Second', startDate: '2026-03-08', duration: 'one_week' })

    await expectHttpError(() => store.updateItem('sprints', second.id, { active: true }), 409)
    await expectHttpError(
      () => store.createItem('sprints', { goal: 'Third', startDate: '2026-03-15', duration: 'one_week', active: true }),
      409,
    )

    // Re-affirming the already-active sprint is fine.
    expect((await store.updateItem('sprints', first.id, { active: true }))!.active).toBe(true)

    // After deactivating, another sprint can take over.
    expect((await store.updateItem('sprints', first.id, { active: false }))!.active).toBe(false)
    expect((await store.updateItem('sprints', second.id, { active: true }))!.active).toBe(true)
  })
})

describe('story sprint assignment', () => {
  async function makeSprint(goal: string) {
    return await store.createItem('sprints', { goal, startDate: '2099-03-01', duration: 'one_week' })
  }

  it('defaults story sprintId to null', async () => {
    await seedEpic()
    const plain = await store.createItem('stories', { epicId: IDS.epic, title: 'S' })
    expect(plain.sprintId).toBeNull()
  })

  it('rejects assigning a story without tasks with 409', async () => {
    await seedEpic()
    const sprint = await makeSprint('Sprint A')
    const story = await store.createItem('stories', { epicId: IDS.epic, title: 'S' })

    await expectHttpError(() => store.updateItem('stories', story.id, { sprintId: sprint.id }), 409)
    expect((await store.getItem('stories', story.id))!.sprintId).toBeNull()
  })

  it('assigns a story once it has at least one task', async () => {
    await seedEpic()
    const sprint = await makeSprint('Sprint A')
    const story = await store.createItem('stories', { epicId: IDS.epic, title: 'S' })
    await store.createItem('tasks', { applicationId: APP, storyId: story.id, title: 'T' })

    expect((await store.updateItem('stories', story.id, { sprintId: sprint.id }))!.sprintId).toBe(sprint.id)
  })

  it('assigns and unassigns a sprint', async () => {
    await seedEpic()
    const sprint = await makeSprint('Sprint A')
    const story = await store.createItem('stories', { epicId: IDS.epic, title: 'S' })
    await store.createItem('tasks', { applicationId: APP, storyId: story.id, title: 'T' })

    expect((await store.updateItem('stories', story.id, { sprintId: sprint.id }))!.sprintId).toBe(sprint.id)
    expect((await store.updateItem('stories', story.id, { sprintId: null }))!.sprintId).toBeNull()
  })

  it('rejects moving a story directly to a second sprint with 409', async () => {
    await seedEpic()
    const a = await makeSprint('Sprint A')
    const b = await makeSprint('Sprint B')
    const story = await store.createItem('stories', { epicId: IDS.epic, title: 'S' })
    await store.createItem('tasks', { applicationId: APP, storyId: story.id, title: 'T' })
    await store.updateItem('stories', story.id, { sprintId: a.id })

    await expectHttpError(() => store.updateItem('stories', story.id, { sprintId: b.id }), 409)
    expect((await store.getItem('stories', story.id))!.sprintId).toBe(a.id)

    // Unassign first, then the move succeeds.
    await store.updateItem('stories', story.id, { sprintId: null })
    expect((await store.updateItem('stories', story.id, { sprintId: b.id }))!.sprintId).toBe(b.id)
  })

  it('allows a no-op re-assignment of the same sprint', async () => {
    await seedEpic()
    const a = await makeSprint('Sprint A')
    const story = await store.createItem('stories', { epicId: IDS.epic, title: 'S' })
    await store.createItem('tasks', { applicationId: APP, storyId: story.id, title: 'T' })
    await store.updateItem('stories', story.id, { sprintId: a.id })
    expect((await store.updateItem('stories', story.id, { sprintId: a.id }))!.sprintId).toBe(a.id)
  })

  it('rejects assigning a story to a sprint that ended before today with 409', async () => {
    await seedEpic()
    const ended = await store.createItem('sprints', { goal: 'Ended', startDate: '2000-03-01', duration: 'one_week' })
    const story = await store.createItem('stories', { epicId: IDS.epic, title: 'S' })
    await store.createItem('tasks', { applicationId: APP, storyId: story.id, title: 'T' })

    await expectHttpError(() => store.updateItem('stories', story.id, { sprintId: ended.id }), 409)
    expect((await store.getItem('stories', story.id))!.sprintId).toBeNull()
  })

  it('allows assigning a story to a sprint that ends today or later', async () => {
    await seedEpic()
    const today = new Date().toISOString().slice(0, 10)
    const endingToday = await store.createItem('sprints', { goal: 'Today', startDate: today, duration: 'one_day' })
    const future = await makeSprint('Future')
    const s1 = await store.createItem('stories', { epicId: IDS.epic, title: 'S1' })
    const s2 = await store.createItem('stories', { epicId: IDS.epic, title: 'S2' })
    await store.createItem('tasks', { applicationId: APP, storyId: s1.id, title: 'T1' })
    await store.createItem('tasks', { applicationId: APP, storyId: s2.id, title: 'T2' })

    expect((await store.updateItem('stories', s1.id, { sprintId: endingToday.id }))!.sprintId).toBe(endingToday.id)
    expect((await store.updateItem('stories', s2.id, { sprintId: future.id }))!.sprintId).toBe(future.id)
  })

  it('rejects creating a story that is already in a sprint with 409', async () => {
    await seedEpic()
    const sprint = await makeSprint('Sprint A')
    await expectHttpError(
      () => store.createItem('stories', { epicId: IDS.epic, title: 'S', sprintId: sprint.id }),
      409,
    )
  })

  it('still allows editing and unassigning a story whose sprint has ended', async () => {
    await seedEpic()
    const sprint = await makeSprint('Sprint A')
    const story = await store.createItem('stories', { epicId: IDS.epic, title: 'S' })
    await store.createItem('tasks', { applicationId: APP, storyId: story.id, title: 'T' })
    await store.updateItem('stories', story.id, { sprintId: sprint.id })
    await store.updateItem('sprints', sprint.id, { startDate: '2000-03-01' })

    expect((await store.updateItem('stories', story.id, { title: 'Renamed' }))!.title).toBe('Renamed')
    expect((await store.updateItem('stories', story.id, { sprintId: sprint.id }))!.sprintId).toBe(sprint.id)
    expect((await store.updateItem('stories', story.id, { sprintId: null }))!.sprintId).toBeNull()
  })

  it('clears story sprintIds when the sprint is deleted', async () => {
    await seedEpic()
    const a = await makeSprint('Sprint A')
    const s1 = await store.createItem('stories', { epicId: IDS.epic, title: 'S1' })
    await store.createItem('tasks', { applicationId: APP, storyId: s1.id, title: 'T1' })
    await store.updateItem('stories', s1.id, { sprintId: a.id })
    const s2 = await store.createItem('stories', { epicId: IDS.epic, title: 'S2' })

    expect(await store.deleteItem('sprints', a.id)).toBe(true)
    expect((await store.getItem('stories', s1.id))!.sprintId).toBeNull()
    expect((await store.getItem('stories', s2.id))!.sprintId).toBeNull()
  })
})

describe('listItems', () => {
  it('filters by exact field match', async () => {
    await seedEpic()
    await seedEpic(IDS.epic2, P1, 'Fixture Epic 2')
    await store.createItem('stories', { epicId: IDS.epic, title: 'S1' })
    await store.createItem('stories', { epicId: IDS.epic2, title: 'S2' })
    await store.createItem('stories', { epicId: IDS.epic, title: 'S3', status: 'todo' })

    expect(await store.listItems('stories', { epicId: IDS.epic })).toHaveLength(2)
    expect(await store.listItems('stories', { epicId: IDS.epic, status: 'todo' })).toHaveLength(1)
    expect(await store.listItems('stories')).toHaveLength(3)
  })

  it('returns no rows for invalid filter values', async () => {
    expect(await store.listItems('stories', { epicId: 'not-a-uuid' })).toHaveLength(0)
    expect(await store.listItems('stories', { status: 'nope' })).toHaveLength(0)
  })
})

describe('required fields on update', () => {
  it('rejects blanking a required field with 400 and keeps the stored value', async () => {
    const epic = await store.createItem('epics', { productId: P1, title: 'Original' })
    await expectHttpError(() => store.updateItem('epics', epic.id, { title: '   ' }), 400)
    expect((await store.getItem('epics', epic.id))!.title).toBe('Original')
  })
})

describe('research projects', () => {
  it('creates a project and rejects a blank name', async () => {
    const project = await store.createItem('projects', { name: 'Paper A', description: 'Desc', owner: 'Ana' })
    expect(project.id).toBeTruthy()
    expect(project.name).toBe('Paper A')
    await expectHttpError(() => store.createItem('projects', { name: '   ' }), 400)
  })

  it('requires research items to reference an existing project', async () => {
    await expectHttpError(() => store.createItem('questions', { projectId: 'nope', title: 'Q' }), 400)
    await expectHttpError(() => store.createItem('reports', { projectId: 'nope', title: 'R' }), 400)
  })

  it('cascades project deletion to questions, results, reports and versions', async () => {
    const project = await store.createItem('projects', { name: 'P' })
    const question = await store.createItem('questions', { projectId: project.id, title: 'Q' })
    const result = await store.createItem('results', { projectId: project.id, questionId: question.id, text: 'R' })
    const report = await store.createItem('reports', { projectId: project.id, title: 'Rep', content: 'C' })

    expect(await store.deleteItem('projects', project.id)).toBe(true)
    expect(await store.getItem('questions', question.id)).toBeUndefined()
    expect(await store.getItem('results', result.id)).toBeUndefined()
    expect(await store.getItem('reports', report.id)).toBeUndefined()
    expect(await store.listItems('reportVersions', { reportId: report.id })).toHaveLength(0)
  })
})

describe('research questions and results', () => {
  async function makeProject() {
    return await store.createItem('projects', { name: 'P' })
  }

  it('links a result to the question project and rejects a mismatch', async () => {
    const p1 = await makeProject()
    const p2 = await makeProject()
    const question = await store.createItem('questions', { projectId: p1.id, title: 'Q' })

    await expectHttpError(
      () => store.createItem('results', { projectId: p2.id, questionId: question.id, text: 'R' }),
      400,
    )
    const result = await store.createItem('results', {
      projectId: p1.id,
      questionId: question.id,
      text: 'R',
      references: ['https://a'],
    })
    expect(result.projectId).toBe(p1.id)
    expect(result.references).toEqual(['https://a'])
  })

  it('validates result text and the references shape', async () => {
    const project = await makeProject()
    const question = await store.createItem('questions', { projectId: project.id, title: 'Q' })

    await expectHttpError(
      () => store.createItem('results', { projectId: project.id, questionId: question.id, text: '  ' }),
      400,
    )
    await expectHttpError(
      () => store.createItem('results', { projectId: project.id, questionId: question.id, text: 'R', references: 'x' as any }),
      400,
    )
    await expectHttpError(
      () => store.createItem('results', { projectId: project.id, questionId: question.id, text: 'R', references: [1] as any }),
      400,
    )

    const result = await store.createItem('results', { projectId: project.id, questionId: question.id, text: 'R' })
    expect(result.references).toEqual([])
    await expectHttpError(() => store.updateItem('results', result.id, { text: ' ' }), 400)
  })

  it('cascades question deletion to its result', async () => {
    const project = await makeProject()
    const question = await store.createItem('questions', { projectId: project.id, title: 'Q' })
    const result = await store.createItem('results', { projectId: project.id, questionId: question.id, text: 'R' })

    expect(await store.deleteItem('questions', question.id)).toBe(true)
    expect(await store.getItem('results', result.id)).toBeUndefined()
  })
})

describe('report versioning', () => {
  async function makeProject() {
    return await store.createItem('projects', { name: 'P' })
  }

  async function makeReport(projectId: string) {
    return await store.createItem('reports', { projectId, title: 'Report', content: 'first draft' })
  }

  it('snapshots version 1 on create and increments on every save', async () => {
    const report = await makeReport((await makeProject()).id)
    expect(report.version).toBe(1)
    expect(await store.listItems('reportVersions', { reportId: report.id })).toHaveLength(1)
    expect((await store.listItems('reportVersions', { reportId: report.id }))[0]).toMatchObject({
      version: 1,
      title: 'Report',
      content: 'first draft',
    })

    const updated = (await store.updateItem('reports', report.id, { content: 'second draft' }))!
    expect(updated.version).toBe(2)
    const versions = await store.listItems('reportVersions', { reportId: report.id })
    expect(versions).toHaveLength(2)
    expect(versions.find(version => version.version === 2)!.content).toBe('second draft')
    expect(versions.find(version => version.version === 1)!.content).toBe('first draft')
  })

  it('increments on a save even when the content did not change', async () => {
    const report = await makeReport((await makeProject()).id)
    const saved = (await store.updateItem('reports', report.id, { content: 'first draft' }))!
    expect(saved.version).toBe(2)
    expect(await store.listItems('reportVersions', { reportId: report.id })).toHaveLength(2)
  })

  it('rejects direct writes to report versions with 403', async () => {
    const report = await makeReport((await makeProject()).id)
    const version = (await store.listItems('reportVersions', { reportId: report.id }))[0]

    await expectHttpError(() => store.createItem('reportVersions', { reportId: report.id, version: 9 }), 403)
    await expectHttpError(() => store.updateItem('reportVersions', version.id, { content: 'edited' }), 403)
    await expectHttpError(() => store.deleteItem('reportVersions', version.id), 403)
  })

  it('validates report references against results in the same project', async () => {
    const p1 = await makeProject()
    const p2 = await makeProject()
    const q1 = await store.createItem('questions', { projectId: p1.id, title: 'Q1' })
    const q2 = await store.createItem('questions', { projectId: p2.id, title: 'Q2' })
    const r1 = await store.createItem('results', { projectId: p1.id, questionId: q1.id, text: 'R1' })
    const r2 = await store.createItem('results', { projectId: p2.id, questionId: q2.id, text: 'R2' })

    const valid = { resultId: r1.id, questionId: q1.id, text: 'ref one' }
    expect((await store.createItem('reports', { projectId: p1.id, title: 'R', references: [valid] })).references).toEqual([valid])

    const crossProject = { resultId: r2.id, questionId: q2.id, text: 'ref two' }
    await expectHttpError(
      () => store.createItem('reports', { projectId: p1.id, title: 'R', references: [crossProject] }),
      400,
    )
    await expectHttpError(
      () => store.createItem('reports', { projectId: p1.id, title: 'R', references: [{ resultId: r1.id, questionId: q2.id, text: 'x' }] }),
      400,
    )
    await expectHttpError(
      () => store.createItem('reports', { projectId: p1.id, title: 'R', references: [{ resultId: r1.id, text: 'x' }] }),
      400,
    )
  })

  it('deletes versions with the report', async () => {
    const report = await makeReport((await makeProject()).id)
    await store.updateItem('reports', report.id, { content: 'second' })
    expect(await store.deleteItem('reports', report.id)).toBe(true)
    expect(await store.listItems('reportVersions', { reportId: report.id })).toHaveLength(0)
  })
})

describe('application repository URL', () => {
  it('stores a valid repository URL and allows clearing it', async () => {
    const application = await store.createItem('applications', {
      productId: P1,
      name: 'App',
      repositoryUrl: 'https://github.com/TryYourIdeas/coronel',
    })
    expect(application.repositoryUrl).toBe('https://github.com/TryYourIdeas/coronel')
    expect((await store.updateItem('applications', application.id, { repositoryUrl: '' }))!.repositoryUrl).toBe('')
  })

  it('rejects an invalid repository URL with 400', async () => {
    await expectHttpError(
      () => store.createItem('applications', { productId: P1, name: 'App', repositoryUrl: 'not a url' }),
      400,
    )
    const application = await store.createItem('applications', { productId: P1, name: 'App' })
    await expectHttpError(
      () => store.updateItem('applications', application.id, { repositoryUrl: 'ftp://example.com' }),
      400,
    )
  })
})

describe('task application associations', () => {
  async function makeApp(name = 'App') {
    return await store.createItem('applications', { productId: P1, name })
  }

  async function makeStory() {
    await seedEpic()
    return await store.createItem('stories', { epicId: IDS.epic, title: 'S' })
  }

  it('requires an existing application to create a task', async () => {
    const story = await makeStory()
    await expectHttpError(() => store.createItem('tasks', { storyId: story.id, title: 'T' }), 400)
    await expectHttpError(
      () => store.createItem('tasks', { storyId: story.id, title: 'T', applicationId: 'nope' }),
      400,
    )

    const application = await makeApp()
    const task = await store.createItem('tasks', { storyId: story.id, title: 'T', applicationId: application.id })
    expect(task.applicationId).toBe(application.id)
    expect(task.moduleId).toBeNull()
    expect(task.componentId).toBeNull()
  })

  it('scopes the module to the application and the component to the module', async () => {
    const application = await makeApp()
    const other = await makeApp('Other')
    const module = await store.createItem('modules', { applicationId: application.id, name: 'M' })
    const otherModule = await store.createItem('modules', { applicationId: other.id, name: 'OM' })
    const component = await store.createItem('components', { moduleId: module.id, name: 'C' })
    const story = await makeStory()

    await expectHttpError(() => store.createItem('tasks', {
      storyId: story.id,
      title: 'T',
      applicationId: application.id,
      moduleId: otherModule.id,
    }), 400)
    await expectHttpError(() => store.createItem('tasks', {
      storyId: story.id,
      title: 'T',
      applicationId: application.id,
      moduleId: module.id,
      componentId: 'missing',
    }), 400)
    await expectHttpError(() => store.createItem('tasks', {
      storyId: story.id,
      title: 'T',
      applicationId: application.id,
      componentId: component.id,
    }), 400)

    const task = await store.createItem('tasks', {
      storyId: story.id,
      title: 'T',
      applicationId: application.id,
      moduleId: module.id,
      componentId: component.id,
    })
    expect(task.moduleId).toBe(module.id)
    expect(task.componentId).toBe(component.id)
  })

  it('clears module and component when the application changes', async () => {
    const application = await makeApp()
    const other = await makeApp('Other')
    const module = await store.createItem('modules', { applicationId: application.id, name: 'M' })
    const component = await store.createItem('components', { moduleId: module.id, name: 'C' })
    const story = await makeStory()
    const task = await store.createItem('tasks', {
      storyId: story.id,
      title: 'T',
      applicationId: application.id,
      moduleId: module.id,
      componentId: component.id,
    })

    const changed = (await store.updateItem('tasks', task.id, { applicationId: other.id }))!
    expect(changed.applicationId).toBe(other.id)
    expect(changed.moduleId).toBeNull()
    expect(changed.componentId).toBeNull()
  })

  it('blocks leaving backlog while a legacy task has no application', async () => {
    const story = await makeStory()
    const application = await makeApp()
    await store.createItem('tasks', { storyId: story.id, title: 'T', applicationId: application.id })

    await testDb.db.update(schema.tasks).set({ applicationId: null }).where(eq(schema.tasks.storyId, story.id))

    await expectHttpError(() => store.updateItem('stories', story.id, { status: 'todo' }), 409)
    expect((await store.updateItem('stories', story.id, { title: 'Renamed' }))!.title).toBe('Renamed')
    expect((await store.updateItem('stories', story.id, { status: 'backlog' }))!.status).toBe('backlog')
  })
})