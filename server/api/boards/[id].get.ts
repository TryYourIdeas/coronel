export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id') ?? ''
  const product = await getItem('products', id)
  if (!product) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }
  const epics = await listItems('epics', { productId: id })
  const stories = []
  for (const epic of epics) {
    for (const story of await listItems('stories', { epicId: epic.id })) {
      const tasks = await listItems('tasks', { storyId: story.id })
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