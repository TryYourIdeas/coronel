// Import = create from a complete AFM document; validation happens before
// anything is written, so a rejected import leaves the registry unchanged.
export default defineEventHandler(async (event) => {
  const body = await readBody(event)
  const raw = body?.raw
  if (typeof raw !== 'string' || !raw.trim()) {
    throw createError({ statusCode: 400, statusMessage: 'raw AFM specification is required' })
  }
  return createAgent(raw)
})
