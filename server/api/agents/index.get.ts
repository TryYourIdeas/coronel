export default defineEventHandler((event) => {
  const raw = Number.parseInt(String(getQuery(event).limit ?? ''), 10)
  const limit = Number.isFinite(raw) ? Math.min(Math.max(raw, 1), 200) : 100
  try {
    return listAgents(undefined, limit)
  }
  catch (err: any) {
    throw createError({ statusCode: 500, statusMessage: `Failed to list agents: ${err?.message || err}` })
  }
})
