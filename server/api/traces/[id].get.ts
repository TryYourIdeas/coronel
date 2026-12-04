export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id') ?? ''
  try {
    const trace = await getTrace(id)
    if (!trace) {
      throw createError({ statusCode: 404, statusMessage: 'Not found' })
    }
    return trace
  }
  catch (err) {
    throw toTraceHttpError(err)
  }
})
