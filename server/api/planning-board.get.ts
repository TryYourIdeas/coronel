import { buildPlanningBoard } from '../../shared/boards'

export default defineEventHandler(() => {
  const today = new Date().toISOString().slice(0, 10)
  return buildPlanningBoard(
    listItems('stories'),
    listItems('epics'),
    listItems('tasks'),
    listItems('sprints'),
    today,
  )
})
