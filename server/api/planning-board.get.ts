import { buildPlanningBoard } from '../../shared/boards'

export default defineEventHandler(async () => {
  const today = new Date().toISOString().slice(0, 10)
  const [stories, epics, tasks, sprints] = await Promise.all([
    listItems('stories'),
    listItems('epics'),
    listItems('tasks'),
    listItems('sprints'),
  ])
  return buildPlanningBoard(stories, epics, tasks, sprints, today)
})