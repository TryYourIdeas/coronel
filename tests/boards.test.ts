import { describe, expect, it } from 'vitest'
import { BOARD_STATUSES, boardStories, buildPlanningBoard, planningBoardColumns, progressPercent, upcomingSprints } from '../shared/boards'
import type { Epic, Sprint, Story, Task } from '../shared/types'

function story(overrides: Partial<Story> & { id: string }): Story {
  return {
    epicId: 'epic-1',
    title: `Story ${overrides.id}`,
    status: 'todo',
    documentIds: [],
    sprintId: null,
    ...overrides,
  } as Story
}

function sprint(overrides: Partial<Sprint> & { id: string }): Sprint {
  return {
    goal: `Sprint ${overrides.id}`,
    startDate: '2026-12-10',
    duration: 'one_week',
    endDate: '2026-12-16',
    active: false,
    createdAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  } as Sprint
}

describe('BOARD_STATUSES', () => {
  it('omits backlog and keeps the lifecycle order', () => {
    expect(BOARD_STATUSES).toEqual(['todo', 'in_progress', 'finished', 'done', 'cancelled'])
  })
})

describe('boardStories', () => {
  it('keeps only stories assigned to a sprint', () => {
    const stories = [
      story({ id: 'a', sprintId: 'sprint-1' }),
      story({ id: 'b', sprintId: null }),
      story({ id: 'c' }),
      story({ id: 'd', sprintId: 'sprint-2', status: 'backlog' }),
    ]
    expect(boardStories(stories).map(s => s.id)).toEqual(['a', 'd'])
  })

  it('returns an empty list when nothing is assigned', () => {
    expect(boardStories([story({ id: 'a' })])).toEqual([])
    expect(boardStories([])).toEqual([])
  })
})

describe('upcomingSprints', () => {
  it('keeps sprints that have not started yet, sorted by start date', () => {
    const sprints = [
      sprint({ id: 'late', startDate: '2026-12-20' }),
      sprint({ id: 'past', startDate: '2026-12-01' }),
      sprint({ id: 'today', startDate: '2026-12-05' }),
      sprint({ id: 'next', startDate: '2026-12-06' }),
    ]
    expect(upcomingSprints(sprints, '2026-12-05').map(s => s.id)).toEqual(['next', 'late'])
  })

  it('includes the active sprint when it has not started', () => {
    const sprints = [sprint({ id: 'a', startDate: '2026-12-06', active: true })]
    expect(upcomingSprints(sprints, '2026-12-05').map(s => s.id)).toEqual(['a'])
  })
})

describe('progressPercent', () => {
  it('rounds the done/total ratio to a percentage', () => {
    expect(progressPercent({ taskDone: 1, taskTotal: 3 })).toBe(33)
    expect(progressPercent({ taskDone: 2, taskTotal: 3 })).toBe(67)
    expect(progressPercent({ taskDone: 3, taskTotal: 3 })).toBe(100)
  })

  it('is zero when there are no tasks', () => {
    expect(progressPercent({ taskDone: 0, taskTotal: 0 })).toBe(0)
  })
})

describe('buildPlanningBoard', () => {
  const epics = [{ id: 'e1', title: 'Epic one' } as Epic, { id: 'e2', title: 'Epic two' } as Epic]
  const tasks = [
    { id: 't1', storyId: 'b1', status: 'done' } as Task,
    { id: 't2', storyId: 'b1', status: 'cancelled' } as Task,
    { id: 't3', storyId: 'b1', status: 'todo' } as Task,
    { id: 't4', storyId: 's1-story', status: 'in_progress' } as Task,
  ]
  const sprints = [
    sprint({ id: 's1', startDate: '2026-12-06' }),
    sprint({ id: 's0', startDate: '2026-12-01' }),
  ]
  const stories = [
    story({ id: 'b1', epicId: 'e1', status: 'backlog' }),
    story({ id: 's1-story', epicId: 'e2', sprintId: 's1' }),
    story({ id: 's0-story', epicId: 'e2', sprintId: 's0' }),
    story({ id: 'todo-unassigned', epicId: 'e1', status: 'todo' }),
  ]

  it('enriches stories with epic title and task progress', () => {
    const board = buildPlanningBoard(stories, epics, tasks, sprints, '2026-12-05')
    const b1 = board.columns[0]!.stories[0]!
    expect(b1.epicTitle).toBe('Epic one')
    expect(b1.taskTotal).toBe(3)
    expect(b1.taskDone).toBe(2) // done + cancelled
  })

  it('builds a backlog column plus one column per upcoming sprint', () => {
    const board = buildPlanningBoard(stories, epics, tasks, sprints, '2026-12-05')
    expect(board.columns.map(c => c.id)).toEqual(['backlog', 's1'])
    expect(board.columns[0]!.stories.map(s => s.id)).toEqual(['b1'])
    expect(board.columns[1]!.stories.map(s => s.id)).toEqual(['s1-story'])
  })

  it('tolerates missing epics and tasks', () => {
    const board = buildPlanningBoard([story({ id: 'x', epicId: 'nope', status: 'backlog' })], [], [], [], '2026-12-05')
    expect(board.columns[0]!.stories[0]).toMatchObject({ id: 'x', epicTitle: '', taskTotal: 0, taskDone: 0 })
  })
})

describe('planningBoardColumns', () => {
  const sprints = [
    sprint({ id: 's2', startDate: '2026-12-20' }),
    sprint({ id: 's1', startDate: '2026-12-06' }),
    sprint({ id: 'started', startDate: '2026-12-01' }),
  ]
  const stories = [
    story({ id: 'backlog-1', status: 'backlog' }),
    story({ id: 'backlog-2', status: 'backlog', sprintId: null }),
    story({ id: 'todo-unassigned', status: 'todo' }),
    story({ id: 'done-unassigned', status: 'done' }),
    story({ id: 'in-s1', sprintId: 's1' }),
    story({ id: 'in-s2', status: 'backlog', sprintId: 's2' }),
    story({ id: 'in-started', sprintId: 'started' }),
  ]

  it('starts with the backlog column and adds one column per upcoming sprint in date order', () => {
    const columns = planningBoardColumns(stories, sprints, '2026-12-05')
    expect(columns.map(c => c.kind)).toEqual(['backlog', 'sprint', 'sprint'])
    expect(columns.map(c => c.id)).toEqual(['backlog', 's1', 's2'])
  })

  it('backlog column holds only unassigned stories in backlog status', () => {
    const columns = planningBoardColumns(stories, sprints, '2026-12-05')
    expect(columns[0]!.stories.map(s => s.id)).toEqual(['backlog-1', 'backlog-2'])
  })

  it('sprint columns hold the stories assigned to each upcoming sprint', () => {
    const columns = planningBoardColumns(stories, sprints, '2026-12-05')
    expect(columns[1]!.stories.map(s => s.id)).toEqual(['in-s1'])
    expect(columns[2]!.stories.map(s => s.id)).toEqual(['in-s2'])
  })

  it('ignores sprints that already started and their stories', () => {
    const columns = planningBoardColumns(stories, sprints, '2026-12-05')
    expect(columns.flatMap(c => c.stories.map(s => s.id))).not.toContain('in-started')
  })

  it('exposes the sprint on each sprint column', () => {
    const columns = planningBoardColumns(stories, sprints, '2026-12-05')
    expect(columns[0]!.sprint).toBeUndefined()
    expect(columns[1]!.sprint?.id).toBe('s1')
  })
})
