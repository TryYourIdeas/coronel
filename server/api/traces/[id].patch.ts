export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id') ?? ''
  const body = await readBody(event)
  const status = body?.status
  if (typeof status !== 'string' || !status.trim()) {
    throw createError({ statusCode: 400, statusMessage: 'status is required' })
  }
  const endMessage = typeof body?.endMessage === 'string' ? body.endMessage : undefined
  const rawTotals = body?.totals
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
  const totals = rawTotals && typeof rawTotals === 'object'
    ? {
        inputTokens: num(rawTotals.inputTokens),
        outputTokens: num(rawTotals.outputTokens),
        totalTokens: num(rawTotals.totalTokens),
        modelCalls: num(rawTotals.modelCalls),
      }
    : undefined
  try {
    const updated = await finishTrace(id, status, endMessage, totals)
    if (!updated) {
      throw createError({ statusCode: 404, statusMessage: 'Not found' })
    }
    return { ok: true }
  }
  catch (err) {
    throw toTraceHttpError(err)
  }
})
