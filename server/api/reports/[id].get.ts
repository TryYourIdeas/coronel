export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id') ?? ''
  const item = await getItem('reports', id)
  if (!item) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }
  return item
})