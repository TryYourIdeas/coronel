export default defineEventHandler(async (event) => {
  const collection = getRouterParam(event, 'collection') ?? ''
  if (!isCollection(collection)) {
    throw createError({ statusCode: 404, statusMessage: `Unknown collection: ${collection}` })
  }
  const filter: Record<string, string> = {}
  for (const [key, value] of Object.entries(getQuery(event))) {
    if (typeof value === 'string' && value) filter[key] = value
  }
  return await listItems(collection, filter)
})
