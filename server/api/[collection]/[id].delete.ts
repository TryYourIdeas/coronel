export default defineEventHandler(async (event) => {
  const collection = getRouterParam(event, 'collection') ?? ''
  const id = getRouterParam(event, 'id') ?? ''
  if (!isCollection(collection)) {
    throw createError({ statusCode: 404, statusMessage: `Unknown collection: ${collection}` })
  }
  if (!(await deleteItem(collection, id))) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }
  return { ok: true }
})
