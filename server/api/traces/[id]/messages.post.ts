export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id') ?? ''
  const body = await readBody(event)
  if (!body || typeof body !== 'object') {
    throw createError({ statusCode: 400, statusMessage: 'Request body must be a JSON object' })
  }
  try {
    await appendMessage(id, {
      kind: String(body.kind ?? ''),
      role: typeof body.role === 'string' ? body.role : undefined,
      content: typeof body.content === 'string' ? body.content : undefined,
      payload: body.payload,
      usage: body.usage,
    })
    return { ok: true }
  }
  catch (err: any) {
    // Foreign-key violation: the trace does not exist.
    if (err?.code === '23503') {
      throw createError({ statusCode: 404, statusMessage: 'Not found' })
    }
    throw toTraceHttpError(err)
  }
})
