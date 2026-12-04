export default defineEventHandler(async (event) => {
  const raw = Number.parseInt(String(getQuery(event).limit ?? ''), 10)
  const limit = Number.isFinite(raw) ? Math.min(Math.max(raw, 1), 200) : 50
  try {
    return await listTraces(limit)
  }
  catch (err) {
    throw toTraceHttpError(err)
  }
})
