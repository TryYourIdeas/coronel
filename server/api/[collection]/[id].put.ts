export default defineEventHandler(async (event) => {
  const collection = getRouterParam(event, 'collection') ?? ''
  const id = getRouterParam(event, 'id') ?? ''
  if (!isCollection(collection)) {
    throw createError({ statusCode: 404, statusMessage: `Unknown collection: ${collection}` })
  }
  const body = await readBody(event)
  if (!body || typeof body !== 'object') {
    throw createError({ statusCode: 400, statusMessage: 'Request body must be a JSON object' })
  }
  const item = await runWithSource(requestSource(event), () => updateItem(collection, id, body))
  if (!item) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }
  return item
})
