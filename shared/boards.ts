import type { BoardStory, Epic, Sprint, Status, Story, Task } from './types'

// The Story board only shows committed work: backlog stories live on the
// planning board until they are assigned to a sprint.
export const BOARD_STATUSES: Exclude<Status, 'backlog'>[] = [
  'todo',
  'in_progress',
  'finished',
  'done',
  'cancelled',
]

export function boardStories<T extends { sprintId?: string | null }>(stories: T[]): T[] {
  return stories.filter(story => !!story.sprintId)
}

export function storyCountsByEpic(stories: { epicId?: string | null }[]): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const story of stories) {
    if (!story.epicId) continue
    counts[story.epicId] = (counts[story.epicId] ?? 0) + 1
  }
  return counts
}

export function taskCountsByStory(tasks: { storyId?: string | null }[]): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const task of tasks) {
    if (!task.storyId) continue
    counts[task.storyId] = (counts[task.storyId] ?? 0) + 1
  }
  return counts
}

export function progressPercent(story: { taskDone: number, taskTotal: number }): number {
  if (!story.taskTotal) return 0
  return Math.round((story.taskDone / story.taskTotal) * 100)
}

// Sprints that can still receive work: the explicitly active one, plus any
// whose date window has not closed yet (running today or not started).
// A sprint that ended before today and is not active is finished and drops off.
export function planningBoardSprints(sprints: Sprint[], today: string): Sprint[] {
  return sprints
    .filter(sprint => sprint.active || sprint.endDate >= today)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
}

export type PlanningColumn = {
  kind: 'backlog' | 'sprint'
  id: string
  label: string
  sprint?: Sprint
  stories: BoardStory[]
}

export function toBoardStory(story: Story, epics: Epic[], tasks: Task[]): BoardStory {
  const storyTasks = tasks.filter(task => task.storyId === story.id)
  return {
    ...story,
    epicTitle: epics.find(epic => epic.id === story.epicId)?.title ?? '',
    taskTotal: storyTasks.length,
    taskDone: storyTasks.filter(task => task.status === 'done' || task.status === 'cancelled').length,
  }
}

export function buildPlanningBoard(
  stories: Story[],
  epics: Epic[],
  tasks: Task[],
  sprints: Sprint[],
  today: string,
): { columns: PlanningColumn[] } {
  const enriched = stories.map(story => toBoardStory(story, epics, tasks))
  return { columns: planningBoardColumns(enriched, sprints, today) }
}

export function planningBoardColumns(stories: BoardStory[], sprints: Sprint[], today: string): PlanningColumn[] {
  const columns: PlanningColumn[] = [{
    kind: 'backlog',
    id: 'backlog',
    label: 'Backlog',
    stories: stories.filter(story => !story.sprintId && story.status === 'backlog'),
  }]
  for (const sprint of planningBoardSprints(sprints, today)) {
    columns.push({
      kind: 'sprint',
      id: sprint.id,
      label: sprint.goal,
      sprint,
      stories: stories.filter(story => story.sprintId === sprint.id),
    })
  }
  return columns
}
