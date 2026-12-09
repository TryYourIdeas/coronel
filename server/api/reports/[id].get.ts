export default defineEventHandler((event) => {
  const id = getRouterParam(event, 'id') ?? ''
  const item = getItem('reports', id)
  if (!item) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }
  return item
})