import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DESCRIPTION_MAX_LENGTH } from '../shared/validation'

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
  const file = join(mkdtempSync(join(tmpdir(), 'planner-store-')), 'db.json')
  writeFileSync(file, JSON.stringify({
    applications: [{ id: 'app-fixture', productId: 'p1', name: 'Fixture App' }],
  }))
  process.env.DATA_FILE = file
  vi.resetModules()
  store = await import('../server/utils/store')
})

describe('createItem', () => {
  it('creates an item with id, createdAt and default status, and persists it', () => {
    const task = store.createItem('tasks', { applicationId: 'app-fixture', storyId: 's1', title: 'Write tests' })

    expect(task.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
    expect(task.status).toBe('backlog')
    expect(task.createdAt).toBeTruthy()
    expect(store.getItem('tasks', task.id)).toEqual(task)

    const onDisk = JSON.parse(readFileSync(process.env.DATA_FILE!, 'utf8'))
    expect(onDisk.tasks).toHaveLength(1)
    expect(onDisk.tasks[0].title).toBe('Write tests')
  })

  it('drops fields outside the collection allow-list', () => {
    const task = store.createItem('tasks', { applicationId: 'app-fixture', storyId: 's1', title: 'T', bogus: 'x', status: 'done' })
    expect((task as any).bogus).toBeUndefined()
    expect(task.status).toBe('done')
  })

  it('defaults story documentIds to an empty array', () => {
    const story = store.createItem('stories', { epicId: 'e1', title: 'S' })
    expect(story.documentIds).toEqual([])
  })

  it('rejects a missing required field with 400', () => {
    expectHttpError(() => store.createItem('tasks', { applicationId: 'app-fixture', storyId: 's1' }), 400)
  })

  it('rejects a blank required field with 400', () => {
    expectHttpError(() => store.createItem('tasks', { applicationId: 'app-fixture', storyId: 's1', title: '   ' }), 400)
  })

  it('rejects an invalid status with 400', () => {
    expectHttpError(() => store.createItem('tasks', { applicationId: 'app-fixture', storyId: 's1', title: 'T', status: 'nope' }), 400)
  })

  it('publishes a created event', () => {
    const task = store.createItem('tasks', { applicationId: 'app-fixture', storyId: 's1', title: 'T' })
    expect(publishEvent).toHaveBeenCalledWith('tasks', 'created', task)
  })
})

describe('updateItem', () => {
  it('updates allow-listed fields, stamps updatedAt and publishes a changes diff', () => {
    const task = store.createItem('tasks', { applicationId: 'app-fixture', storyId: 's1', title: 'before' })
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
    const task = store.createItem('tasks', { applicationId: 'app-fixture', storyId: 's1', title: 'same' })
    publishEvent.mockClear()

    store.updateItem('tasks', task.id, { title: 'same' })

    expect(publishEvent.mock.calls[0][3]).toEqual({})
  })

  it('returns undefined for an unknown id', () => {
    expect(store.updateItem('tasks', 'missing', { title: 'x' })).toBeUndefined()
  })

  it('rejects an invalid status with 400', () => {
    const task = store.createItem('tasks', { applicationId: 'app-fixture', storyId: 's1', title: 'T' })
    expectHttpError(() => store.updateItem('tasks', task.id, { status: 'nope' }), 400)
  })
})

describe('epic description editing', () => {
  it('persists a changed description, stamps updatedAt and publishes the diff', async () => {
    const epic = store.createItem('epics', { productId: 'p1', title: 'E', description: 'before' })
    publishEvent.mockClear()
    await new Promise(resolve => setTimeout(resolve, 5))

    const updated = store.updateItem('epics', epic.id, { description: 'after' })

    expect(updated!.description).toBe('after')
    expect(store.getItem('epics', epic.id)!.description).toBe('after')
    expect(JSON.parse(readFileSync(process.env.DATA_FILE!, 'utf8')).epics[0].description).toBe('after')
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
    const epic = store.createItem('epics', { productId: 'p1', title: 'E', description: 'one' })
    // updateItem returns the live record, so capture the stamps themselves.
    const first = store.updateItem('epics', epic.id, { description: 'two' })!.updatedAt as string
    await new Promise(resolve => setTimeout(resolve, 5))
    const second = store.updateItem('epics', epic.id, { description: 'three' })!.updatedAt as string
    expect(second > first).toBe(true)
  })

  it('accepts a description of exactly the maximum length', () => {
    const epic = store.createItem('epics', {
      productId: 'p1',
      title: 'E',
      description: 'a'.repeat(DESCRIPTION_MAX_LENGTH),
    })
    expect(epic.description).toHaveLength(DESCRIPTION_MAX_LENGTH)
  })

  it('rejects an over-long description on update with 400 and leaves the epic untouched', () => {
    const epic = store.createItem('epics', { productId: 'p1', title: 'E', description: 'kept' })
    publishEvent.mockClear()

    expectHttpError(
      () => store.updateItem('epics', epic.id, { description: 'a'.repeat(DESCRIPTION_MAX_LENGTH + 1) }),
      400,
    )

    expect(store.getItem('epics', epic.id)!.description).toBe('kept')
    expect(publishEvent).not.toHaveBeenCalled()
  })

  it('rejects an over-long description on create with 400', () => {
    expectHttpError(
      () => store.createItem('epics', { productId: 'p1', title: 'E', description: 'a'.repeat(DESCRIPTION_MAX_LENGTH + 1) }),
      400,
    )
    expect(store.listItems('epics')).toHaveLength(0)
  })

  it('applies the same limit to other collections that carry a description', () => {
    const story = store.createItem('stories', { epicId: 'e1', title: 'S', description: 'kept' })
    expectHttpError(
      () => store.updateItem('stories', story.id, { description: 'a'.repeat(DESCRIPTION_MAX_LENGTH + 1) }),
      400,
    )
    expect(store.getItem('stories', story.id)!.description).toBe('kept')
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
    const task = store.createItem('tasks', { applicationId: 'app-fixture', storyId: story.id, title: 'T' })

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
    const task = store.createItem('tasks', { applicationId: 'app-fixture', storyId: story.id, title: 'T' })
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

describe('sprints collection', () => {
  it('creates a sprint with derived endDate and inactive default', () => {
    const sprint = store.createItem('sprints', {
      goal: 'Ship comments',
      startDate: '2026-03-02',
      duration: 'one_week',
    })

    expect(sprint.id).toBeTruthy()
    expect(sprint.createdAt).toBeTruthy()
    expect(sprint.endDate).toBe('2026-03-08')
    expect(sprint.active).toBe(false)
  })

  it('ignores a client-sent endDate', () => {
    const sprint = store.createItem('sprints', {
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
  ])('derives the endDate for %s', (duration, expected) => {
    const sprint = store.createItem('sprints', { goal: 'G', startDate: '2026-03-01', duration })
    expect(sprint.endDate).toBe(expected)
  })

  it('recomputes endDate when startDate or duration changes', () => {
    const sprint = store.createItem('sprints', { goal: 'G', startDate: '2026-03-01', duration: 'one_week' })
    expect(sprint.endDate).toBe('2026-03-07')

    expect(store.updateItem('sprints', sprint.id, { duration: 'two_weeks' })!.endDate).toBe('2026-03-14')
    expect(store.updateItem('sprints', sprint.id, { startDate: '2026-04-01' })!.endDate).toBe('2026-04-14')
    expect(store.updateItem('sprints', sprint.id, { goal: 'Renamed' })!.endDate).toBe('2026-04-14')
  })

  it('rejects each missing required field with 400', () => {
    const base = { goal: 'G', startDate: '2026-03-01', duration: 'one_week' }
    for (const field of ['goal', 'startDate', 'duration'] as const) {
      const data = { ...base }
      delete data[field]
      expectHttpError(() => store.createItem('sprints', data), 400)
    }
  })

  it('rejects an unknown duration with 400', () => {
    expectHttpError(
      () => store.createItem('sprints', { goal: 'G', startDate: '2026-03-01', duration: 'six_weeks' }),
      400,
    )
    const sprint = store.createItem('sprints', { goal: 'G', startDate: '2026-03-01', duration: 'one_week' })
    expectHttpError(() => store.updateItem('sprints', sprint.id, { duration: 'nope' }), 400)
  })

  it('rejects an invalid startDate with 400', () => {
    expectHttpError(
      () => store.createItem('sprints', { goal: 'G', startDate: 'March 1st', duration: 'one_week' }),
      400,
    )
    const sprint = store.createItem('sprints', { goal: 'G', startDate: '2026-03-01', duration: 'one_week' })
    expectHttpError(() => store.updateItem('sprints', sprint.id, { startDate: '2026-02-30' }), 400)
  })

  it('rejects a non-boolean active with 400', () => {
    expectHttpError(
      () => store.createItem('sprints', { goal: 'G', startDate: '2026-03-01', duration: 'one_week', active: 'yes' }),
      400,
    )
  })

  it('enforces a single active sprint on activation and creation', () => {
    const first = store.createItem('sprints', { goal: 'First', startDate: '2026-03-01', duration: 'one_week', active: true })
    const second = store.createItem('sprints', { goal: 'Second', startDate: '2026-03-08', duration: 'one_week' })

    expectHttpError(() => store.updateItem('sprints', second.id, { active: true }), 409)
    expectHttpError(
      () => store.createItem('sprints', { goal: 'Third', startDate: '2026-03-15', duration: 'one_week', active: true }),
      409,
    )

    // Re-affirming the already-active sprint is fine.
    expect(store.updateItem('sprints', first.id, { active: true })!.active).toBe(true)

    // After deactivating, another sprint can take over.
    expect(store.updateItem('sprints', first.id, { active: false })!.active).toBe(false)
    expect(store.updateItem('sprints', second.id, { active: true })!.active).toBe(true)
  })
})

describe('story sprint assignment', () => {
  function makeSprint(goal: string) {
    return store.createItem('sprints', { goal, startDate: '2099-03-01', duration: 'one_week' })
  }

  it('defaults story sprintId to null', () => {
    const plain = store.createItem('stories', { epicId: 'e1', title: 'S' })
    expect(plain.sprintId).toBeNull()
  })

  it('rejects assigning a story without tasks with 409', () => {
    const sprint = makeSprint('Sprint A')
    const story = store.createItem('stories', { epicId: 'e1', title: 'S' })

    expectHttpError(() => store.updateItem('stories', story.id, { sprintId: sprint.id }), 409)
    expect(store.getItem('stories', story.id)!.sprintId).toBeNull()
  })

  it('assigns a story once it has at least one task', () => {
    const sprint = makeSprint('Sprint A')
    const story = store.createItem('stories', { epicId: 'e1', title: 'S' })
    store.createItem('tasks', { applicationId: 'app-fixture', storyId: story.id, title: 'T' })

    expect(store.updateItem('stories', story.id, { sprintId: sprint.id })!.sprintId).toBe(sprint.id)
  })

  it('assigns and unassigns a sprint', () => {
    const sprint = makeSprint('Sprint A')
    const story = store.createItem('stories', { epicId: 'e1', title: 'S' })
    store.createItem('tasks', { applicationId: 'app-fixture', storyId: story.id, title: 'T' })

    expect(store.updateItem('stories', story.id, { sprintId: sprint.id })!.sprintId).toBe(sprint.id)
    expect(store.updateItem('stories', story.id, { sprintId: null })!.sprintId).toBeNull()
  })

  it('rejects moving a story directly to a second sprint with 409', () => {
    const a = makeSprint('Sprint A')
    const b = makeSprint('Sprint B')
    const story = store.createItem('stories', { epicId: 'e1', title: 'S' })
    store.createItem('tasks', { applicationId: 'app-fixture', storyId: story.id, title: 'T' })
    store.updateItem('stories', story.id, { sprintId: a.id })

    expectHttpError(() => store.updateItem('stories', story.id, { sprintId: b.id }), 409)
    expect(store.getItem('stories', story.id)!.sprintId).toBe(a.id)

    // Unassign first, then the move succeeds.
    store.updateItem('stories', story.id, { sprintId: null })
    expect(store.updateItem('stories', story.id, { sprintId: b.id })!.sprintId).toBe(b.id)
  })

  it('allows a no-op re-assignment of the same sprint', () => {
    const a = makeSprint('Sprint A')
    const story = store.createItem('stories', { epicId: 'e1', title: 'S' })
    store.createItem('tasks', { applicationId: 'app-fixture', storyId: story.id, title: 'T' })
    store.updateItem('stories', story.id, { sprintId: a.id })
    expect(store.updateItem('stories', story.id, { sprintId: a.id })!.sprintId).toBe(a.id)
  })

  it('rejects assigning a story to a sprint that ended before today with 409', () => {
    const ended = store.createItem('sprints', { goal: 'Ended', startDate: '2000-03-01', duration: 'one_week' })
    const story = store.createItem('stories', { epicId: 'e1', title: 'S' })
    store.createItem('tasks', { applicationId: 'app-fixture', storyId: story.id, title: 'T' })

    expectHttpError(() => store.updateItem('stories', story.id, { sprintId: ended.id }), 409)
    expect(store.getItem('stories', story.id)!.sprintId).toBeNull()
  })

  it('allows assigning a story to a sprint that ends today or later', () => {
    const today = new Date().toISOString().slice(0, 10)
    const endingToday = store.createItem('sprints', { goal: 'Today', startDate: today, duration: 'one_day' })
    const future = makeSprint('Future')
    const s1 = store.createItem('stories', { epicId: 'e1', title: 'S1' })
    const s2 = store.createItem('stories', { epicId: 'e1', title: 'S2' })
    store.createItem('tasks', { applicationId: 'app-fixture', storyId: s1.id, title: 'T1' })
    store.createItem('tasks', { applicationId: 'app-fixture', storyId: s2.id, title: 'T2' })

    expect(store.updateItem('stories', s1.id, { sprintId: endingToday.id })!.sprintId).toBe(endingToday.id)
    expect(store.updateItem('stories', s2.id, { sprintId: future.id })!.sprintId).toBe(future.id)
  })

  it('rejects creating a story that is already in a sprint with 409', () => {
    const sprint = makeSprint('Sprint A')
    expectHttpError(
      () => store.createItem('stories', { epicId: 'e1', title: 'S', sprintId: sprint.id }),
      409,
    )
  })

  it('still allows editing and unassigning a story whose sprint has ended', () => {
    const sprint = makeSprint('Sprint A')
    const story = store.createItem('stories', { epicId: 'e1', title: 'S' })
    store.createItem('tasks', { applicationId: 'app-fixture', storyId: story.id, title: 'T' })
    store.updateItem('stories', story.id, { sprintId: sprint.id })
    store.updateItem('sprints', sprint.id, { startDate: '2000-03-01' })

    expect(store.updateItem('stories', story.id, { title: 'Renamed' })!.title).toBe('Renamed')
    expect(store.updateItem('stories', story.id, { sprintId: sprint.id })!.sprintId).toBe(sprint.id)
    expect(store.updateItem('stories', story.id, { sprintId: null })!.sprintId).toBeNull()
  })

  it('clears story sprintIds when the sprint is deleted', () => {
    const a = makeSprint('Sprint A')
    const s1 = store.createItem('stories', { epicId: 'e1', title: 'S1' })
    store.createItem('tasks', { applicationId: 'app-fixture', storyId: s1.id, title: 'T1' })
    store.updateItem('stories', s1.id, { sprintId: a.id })
    const s2 = store.createItem('stories', { epicId: 'e1', title: 'S2' })

    expect(store.deleteItem('sprints', a.id)).toBe(true)
    expect(store.getItem('stories', s1.id)!.sprintId).toBeNull()
    expect(store.getItem('stories', s2.id)!.sprintId).toBeNull()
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

describe('required fields on update', () => {
  it('rejects blanking a required field with 400 and keeps the stored value', () => {
    const epic = store.createItem('epics', { productId: 'p1', title: 'Original' })
    expectHttpError(() => store.updateItem('epics', epic.id, { title: '   ' }), 400)
    expect(store.getItem('epics', epic.id)!.title).toBe('Original')
  })
})

describe('research projects', () => {
  it('creates a project and rejects a blank name', () => {
    const project = store.createItem('projects', { name: 'Paper A', description: 'Desc', owner: 'Ana' })
    expect(project.id).toBeTruthy()
    expect(project.name).toBe('Paper A')
    expectHttpError(() => store.createItem('projects', { name: '   ' }), 400)
  })

  it('requires research items to reference an existing project', () => {
    expectHttpError(() => store.createItem('questions', { projectId: 'nope', title: 'Q' }), 400)
    expectHttpError(() => store.createItem('reports', { projectId: 'nope', title: 'R' }), 400)
  })

  it('cascades project deletion to questions, results, reports and versions', () => {
    const project = store.createItem('projects', { name: 'P' })
    const question = store.createItem('questions', { projectId: project.id, title: 'Q' })
    const result = store.createItem('results', { projectId: project.id, questionId: question.id, text: 'R' })
    const report = store.createItem('reports', { projectId: project.id, title: 'Rep', content: 'C' })

    expect(store.deleteItem('projects', project.id)).toBe(true)
    expect(store.getItem('questions', question.id)).toBeUndefined()
    expect(store.getItem('results', result.id)).toBeUndefined()
    expect(store.getItem('reports', report.id)).toBeUndefined()
    expect(store.listItems('reportVersions', { reportId: report.id })).toHaveLength(0)
  })
})

describe('research questions and results', () => {
  function makeProject() {
    return store.createItem('projects', { name: 'P' })
  }

  it('links a result to the question project and rejects a mismatch', () => {
    const p1 = makeProject()
    const p2 = makeProject()
    const question = store.createItem('questions', { projectId: p1.id, title: 'Q' })

    expectHttpError(
      () => store.createItem('results', { projectId: p2.id, questionId: question.id, text: 'R' }),
      400,
    )
    const result = store.createItem('results', { projectId: p1.id, questionId: question.id, text: 'R', references: ['https://a'] })
    expect(result.projectId).toBe(p1.id)
    expect(result.references).toEqual(['https://a'])
  })

  it('validates result text and the references shape', () => {
    const project = makeProject()
    const question = store.createItem('questions', { projectId: project.id, title: 'Q' })

    expectHttpError(() => store.createItem('results', { projectId: project.id, questionId: question.id, text: '  ' }), 400)
    expectHttpError(() => store.createItem('results', { projectId: project.id, questionId: question.id, text: 'R', references: 'x' as any }), 400)
    expectHttpError(() => store.createItem('results', { projectId: project.id, questionId: question.id, text: 'R', references: [1] as any }), 400)

    const result = store.createItem('results', { projectId: project.id, questionId: question.id, text: 'R' })
    expect(result.references).toEqual([])
    expectHttpError(() => store.updateItem('results', result.id, { text: ' ' }), 400)
  })

  it('cascades question deletion to its result', () => {
    const project = makeProject()
    const question = store.createItem('questions', { projectId: project.id, title: 'Q' })
    const result = store.createItem('results', { projectId: project.id, questionId: question.id, text: 'R' })

    expect(store.deleteItem('questions', question.id)).toBe(true)
    expect(store.getItem('results', result.id)).toBeUndefined()
  })
})

describe('report versioning', () => {
  function makeProject() {
    return store.createItem('projects', { name: 'P' })
  }

  function makeReport(projectId: string) {
    return store.createItem('reports', { projectId, title: 'Report', content: 'first draft' })
  }

  it('snapshots version 1 on create and increments on every save', () => {
    const report = makeReport(makeProject().id)
    expect(report.version).toBe(1)
    expect(store.listItems('reportVersions', { reportId: report.id })).toHaveLength(1)
    expect(store.listItems('reportVersions', { reportId: report.id })[0]).toMatchObject({
      version: 1,
      title: 'Report',
      content: 'first draft',
    })

    const updated = store.updateItem('reports', report.id, { content: 'second draft' })!
    expect(updated.version).toBe(2)
    const versions = store.listItems('reportVersions', { reportId: report.id })
    expect(versions).toHaveLength(2)
    expect(versions.find(v => v.version === 2)!.content).toBe('second draft')
    expect(versions.find(v => v.version === 1)!.content).toBe('first draft')
  })

  it('increments on a save even when the content did not change', () => {
    const report = makeReport(makeProject().id)
    const saved = store.updateItem('reports', report.id, { content: 'first draft' })!
    expect(saved.version).toBe(2)
    expect(store.listItems('reportVersions', { reportId: report.id })).toHaveLength(2)
  })

  it('rejects direct writes to report versions with 403', () => {
    const report = makeReport(makeProject().id)
    const version = store.listItems('reportVersions', { reportId: report.id })[0]

    expectHttpError(() => store.createItem('reportVersions', { reportId: report.id, version: 9 }), 403)
    expectHttpError(() => store.updateItem('reportVersions', version.id, { content: 'edited' }), 403)
    expectHttpError(() => store.deleteItem('reportVersions', version.id), 403)
  })

  it('validates report references against results in the same project', () => {
    const p1 = makeProject()
    const p2 = makeProject()
    const q1 = store.createItem('questions', { projectId: p1.id, title: 'Q1' })
    const q2 = store.createItem('questions', { projectId: p2.id, title: 'Q2' })
    const r1 = store.createItem('results', { projectId: p1.id, questionId: q1.id, text: 'R1' })
    const r2 = store.createItem('results', { projectId: p2.id, questionId: q2.id, text: 'R2' })

    const valid = { resultId: r1.id, questionId: q1.id, text: 'ref one' }
    expect(store.createItem('reports', { projectId: p1.id, title: 'R', references: [valid] }).references).toEqual([valid])

    const crossProject = { resultId: r2.id, questionId: q2.id, text: 'ref two' }
    expectHttpError(() => store.createItem('reports', { projectId: p1.id, title: 'R', references: [crossProject] }), 400)
    expectHttpError(() => store.createItem('reports', { projectId: p1.id, title: 'R', references: [{ resultId: r1.id, questionId: q2.id, text: 'x' }] }), 400)
    expectHttpError(() => store.createItem('reports', { projectId: p1.id, title: 'R', references: [{ resultId: r1.id, text: 'x' }] }), 400)
  })

  it('deletes versions with the report', () => {
    const report = makeReport(makeProject().id)
    store.updateItem('reports', report.id, { content: 'second' })
    expect(store.deleteItem('reports', report.id)).toBe(true)
    expect(store.listItems('reportVersions', { reportId: report.id })).toHaveLength(0)
  })
})

describe('application repository URL', () => {
  it('stores a valid repository URL and allows clearing it', () => {
    const application = store.createItem('applications', {
      productId: 'p1',
      name: 'App',
      repositoryUrl: 'https://github.com/TryYourIdeas/coronel',
    })
    expect(application.repositoryUrl).toBe('https://github.com/TryYourIdeas/coronel')
    expect(store.updateItem('applications', application.id, { repositoryUrl: '' })!.repositoryUrl).toBe('')
  })

  it('rejects an invalid repository URL with 400', () => {
    expectHttpError(
      () => store.createItem('applications', { productId: 'p1', name: 'App', repositoryUrl: 'not a url' }),
      400,
    )
    const application = store.createItem('applications', { productId: 'p1', name: 'App' })
    expectHttpError(() => store.updateItem('applications', application.id, { repositoryUrl: 'ftp://example.com' }), 400)
  })
})

describe('task application associations', () => {
  function makeApp(name = 'App') {
    return store.createItem('applications', { productId: 'p1', name })
  }

  function makeStory() {
    return store.createItem('stories', { epicId: 'e1', title: 'S' })
  }

  it('requires an existing application to create a task', () => {
    const story = makeStory()
    expectHttpError(() => store.createItem('tasks', { storyId: story.id, title: 'T' }), 400)
    expectHttpError(
      () => store.createItem('tasks', { storyId: story.id, title: 'T', applicationId: 'nope' }),
      400,
    )

    const application = makeApp()
    const task = store.createItem('tasks', { storyId: story.id, title: 'T', applicationId: application.id })
    expect(task.applicationId).toBe(application.id)
    expect(task.moduleId).toBeNull()
    expect(task.componentId).toBeNull()
  })

  it('scopes the module to the application and the component to the module', () => {
    const application = makeApp()
    const other = makeApp('Other')
    const module = store.createItem('modules', { applicationId: application.id, name: 'M' })
    const otherModule = store.createItem('modules', { applicationId: other.id, name: 'OM' })
    const component = store.createItem('components', { moduleId: module.id, name: 'C' })
    const story = makeStory()

    expectHttpError(() => store.createItem('tasks', {
      storyId: story.id,
      title: 'T',
      applicationId: application.id,
      moduleId: otherModule.id,
    }), 400)
    expectHttpError(() => store.createItem('tasks', {
      storyId: story.id,
      title: 'T',
      applicationId: application.id,
      moduleId: module.id,
      componentId: 'missing',
    }), 400)
    expectHttpError(() => store.createItem('tasks', {
      storyId: story.id,
      title: 'T',
      applicationId: application.id,
      componentId: component.id,
    }), 400)

    const task = store.createItem('tasks', {
      storyId: story.id,
      title: 'T',
      applicationId: application.id,
      moduleId: module.id,
      componentId: component.id,
    })
    expect(task.moduleId).toBe(module.id)
    expect(task.componentId).toBe(component.id)
  })

  it('clears module and component when the application changes', () => {
    const application = makeApp()
    const other = makeApp('Other')
    const module = store.createItem('modules', { applicationId: application.id, name: 'M' })
    const component = store.createItem('components', { moduleId: module.id, name: 'C' })
    const story = makeStory()
    const task = store.createItem('tasks', {
      storyId: story.id,
      title: 'T',
      applicationId: application.id,
      moduleId: module.id,
      componentId: component.id,
    })

    const changed = store.updateItem('tasks', task.id, { applicationId: other.id })!
    expect(changed.applicationId).toBe(other.id)
    expect(changed.moduleId).toBeNull()
    expect(changed.componentId).toBeNull()
  })

  it('blocks leaving backlog while a legacy task has no application', async () => {
    const story = makeStory()
    const application = makeApp()
    store.createItem('tasks', { storyId: story.id, title: 'T', applicationId: application.id })

    const file = process.env.DATA_FILE!
    const disk = JSON.parse(readFileSync(file, 'utf8'))
    delete disk.tasks[0].applicationId
    writeFileSync(file, JSON.stringify(disk))
    vi.resetModules()
    store = await import('../server/utils/store')

    expectHttpError(() => store.updateItem('stories', story.id, { status: 'todo' }), 409)
    expect(store.updateItem('stories', story.id, { title: 'Renamed' })!.title).toBe('Renamed')
    expect(store.updateItem('stories', story.id, { status: 'backlog' })!.status).toBe('backlog')
  })
})
