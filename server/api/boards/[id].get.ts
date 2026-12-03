export default defineEventHandler((event) => {
  const id = getRouterParam(event, 'id') ?? ''
  const product = getItem('products', id)
  if (!product) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }
  const epics = listItems('epics', { productId: id })
  const stories = []
  for (const epic of epics) {
    for (const story of listItems('stories', { epicId: epic.id })) {
      const tasks = listItems('tasks', { storyId: story.id })
      stories.push({
        ...story,
        epicTitle: epic.title,
        taskTotal: tasks.length,
        taskDone: tasks.filter(t => t.status === 'done' || t.status === 'cancelled').length,
      })
    }
  }
  return { product, epics, stories }
})
