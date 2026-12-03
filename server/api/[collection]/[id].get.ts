export default defineEventHandler((event) => {
  const collection = getRouterParam(event, 'collection') ?? ''
  const id = getRouterParam(event, 'id') ?? ''
  if (!isCollection(collection)) {
    throw createError({ statusCode: 404, statusMessage: `Unknown collection: ${collection}` })
  }
  const item = getItem(collection, id)
  if (!item) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }
  return item
})
