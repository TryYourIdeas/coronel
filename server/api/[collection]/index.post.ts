export default defineEventHandler(async (event) => {
  const collection = getRouterParam(event, 'collection') ?? ''
  if (!isCollection(collection)) {
    throw createError({ statusCode: 404, statusMessage: `Unknown collection: ${collection}` })
  }
  const body = await readBody(event)
  if (!body || typeof body !== 'object') {
    throw createError({ statusCode: 400, statusMessage: 'Request body must be a JSON object' })
  }
  return await runWithSource(requestSource(event), () => createItem(collection, body))
})
