import { describe, expect, it } from 'vitest'
import { BOARD_STATUSES, boardStories, buildPlanningBoard, planningBoardColumns, planningBoardSprints, progressPercent, storyCountsByEpic, taskCountsByStory } from '../shared/boards'
import { deriveEndDate } from '../shared/sprints'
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

// endDate is derived like the store does, so fixtures cannot drift into the
// impossible start/end combinations a hand-written default would allow.
function sprint(overrides: Partial<Sprint> & { id: string }): Sprint {
  const startDate = overrides.startDate ?? '2026-12-10'
  const duration = overrides.duration ?? 'one_week'
  return {
    goal: `Sprint ${overrides.id}`,
    startDate,
    duration,
    endDate: deriveEndDate(startDate, duration),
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

describe('planningBoardSprints', () => {
  it('keeps sprints that have not started yet, sorted by start date', () => {
    const sprints = [
      sprint({ id: 'late', startDate: '2026-12-20' }),
      sprint({ id: 'next', startDate: '2026-12-06' }),
    ]
    expect(planningBoardSprints(sprints, '2026-12-05').map(s => s.id)).toEqual(['next', 'late'])
  })

  it('keeps a sprint running today even when it is not the active one', () => {
    const sprints = [sprint({ id: 'running', startDate: '2026-12-01' })] // ends 2026-12-07
    expect(planningBoardSprints(sprints, '2026-12-05').map(s => s.id)).toEqual(['running'])
  })

  it('keeps the active sprint after its dates have passed', () => {
    const sprints = [sprint({ id: 'a', startDate: '2026-11-01', active: true })] // ended 2026-11-07
    expect(planningBoardSprints(sprints, '2026-12-05').map(s => s.id)).toEqual(['a'])
  })

  it('drops inactive sprints that ended before today, keeping one that ends today', () => {
    const sprints = [
      sprint({ id: 'finished', startDate: '2026-11-01' }), // ended 2026-11-07
      sprint({ id: 'ends-today', startDate: '2026-11-29' }), // ends 2026-12-05
    ]
    expect(planningBoardSprints(sprints, '2026-12-05').map(s => s.id)).toEqual(['ends-today'])
  })

  it('sorts the active sprint into date order alongside future ones', () => {
    const sprints = [
      sprint({ id: 'future', startDate: '2026-12-20' }),
      sprint({ id: 'active', startDate: '2026-12-01', active: true }),
    ]
    expect(planningBoardSprints(sprints, '2026-12-05').map(s => s.id)).toEqual(['active', 'future'])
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

  it('builds a backlog column plus one column per active and future sprint', () => {
    const board = buildPlanningBoard(stories, epics, tasks, sprints, '2026-12-05')
    expect(board.columns.map(c => c.id)).toEqual(['backlog', 's0', 's1'])
    expect(board.columns[0]!.stories.map(s => s.id)).toEqual(['b1'])
    expect(board.columns[1]!.stories.map(s => s.id)).toEqual(['s0-story'])
    expect(board.columns[2]!.stories.map(s => s.id)).toEqual(['s1-story'])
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
    sprint({ id: 'running', startDate: '2026-12-01' }),
    sprint({ id: 'active', startDate: '2026-11-20', active: true }),
    sprint({ id: 'finished', startDate: '2026-11-01' }),
  ]
  const stories = [
    story({ id: 'backlog-1', status: 'backlog' }),
    story({ id: 'backlog-2', status: 'backlog', sprintId: null }),
    story({ id: 'todo-unassigned', status: 'todo' }),
    story({ id: 'done-unassigned', status: 'done' }),
    story({ id: 'in-active', sprintId: 'active' }),
    story({ id: 'in-running', sprintId: 'running' }),
    story({ id: 'in-s1', sprintId: 's1' }),
    story({ id: 'in-s2', status: 'backlog', sprintId: 's2' }),
    story({ id: 'in-finished', sprintId: 'finished' }),
  ]

  it('starts with the backlog column and adds active and future sprints in date order', () => {
    const columns = planningBoardColumns(stories, sprints, '2026-12-05')
    expect(columns.map(c => c.kind)).toEqual(['backlog', 'sprint', 'sprint', 'sprint', 'sprint'])
    expect(columns.map(c => c.id)).toEqual(['backlog', 'active', 'running', 's1', 's2'])
  })

  it('backlog column holds only unassigned stories in backlog status', () => {
    const columns = planningBoardColumns(stories, sprints, '2026-12-05')
    expect(columns[0]!.stories.map(s => s.id)).toEqual(['backlog-1', 'backlog-2'])
  })

  it('each sprint column holds the stories assigned to that sprint', () => {
    const columns = planningBoardColumns(stories, sprints, '2026-12-05')
    expect(columns[1]!.stories.map(s => s.id)).toEqual(['in-active'])
    expect(columns[2]!.stories.map(s => s.id)).toEqual(['in-running'])
    expect(columns[3]!.stories.map(s => s.id)).toEqual(['in-s1'])
    expect(columns[4]!.stories.map(s => s.id)).toEqual(['in-s2'])
  })

  it('omits finished sprints and the stories assigned to them', () => {
    const columns = planningBoardColumns(stories, sprints, '2026-12-05')
    expect(columns.map(c => c.id)).not.toContain('finished')
    expect(columns.flatMap(c => c.stories.map(s => s.id))).not.toContain('in-finished')
  })

  it('exposes the sprint and its goal as the column label', () => {
    const columns = planningBoardColumns(stories, sprints, '2026-12-05')
    expect(columns[0]!.sprint).toBeUndefined()
    expect(columns[0]!.label).toBe('Backlog')
    expect(columns[1]!.sprint?.id).toBe('active')
    expect(columns[1]!.label).toBe('Sprint active')
  })
})

describe('storyCountsByEpic', () => {
  it('counts every story in an epic regardless of status', () => {
    const counts = storyCountsByEpic([
      story({ id: 'a', epicId: 'e1' }),
      story({ id: 'b', epicId: 'e1', status: 'done' }),
      story({ id: 'c', epicId: 'e2', status: 'backlog' }),
    ])
    expect(counts).toEqual({ e1: 2, e2: 1 })
  })

  it('ignores stories without an epic and returns an empty map when there are none', () => {
    expect(storyCountsByEpic([{ epicId: null }, { epicId: undefined }, { epicId: 'e1' }])).toEqual({ e1: 1 })
    expect(storyCountsByEpic([])).toEqual({})
  })
})

describe('taskCountsByStory', () => {
  it('counts every task per story regardless of status', () => {
    expect(taskCountsByStory([
      { storyId: 's1', status: 'todo' },
      { storyId: 's1', status: 'done' },
      { storyId: 's2', status: 'cancelled' },
    ])).toEqual({ s1: 2, s2: 1 })
  })

  it('ignores tasks without a story and returns an empty map when there are none', () => {
    expect(taskCountsByStory([{ storyId: null }, { storyId: undefined }, { storyId: 's1' }])).toEqual({ s1: 1 })
    expect(taskCountsByStory([])).toEqual({})
  })
})
