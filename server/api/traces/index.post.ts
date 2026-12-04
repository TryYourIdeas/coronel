export default defineEventHandler(async (event) => {
  const body = await readBody(event)
  const agent = body?.agent
  const initialMessage = body?.initialMessage
  if (typeof agent !== 'string' || !agent.trim()) {
    throw createError({ statusCode: 400, statusMessage: 'agent is required' })
  }
  if (typeof initialMessage !== 'string' || !initialMessage.trim()) {
    throw createError({ statusCode: 400, statusMessage: 'initialMessage is required' })
  }
  try {
    const id = await createTrace({
      agent: agent.trim(),
      label: typeof body?.label === 'string' ? body.label.slice(0, 200) : '',
      initialMessage,
    })
    return { id }
  }
  catch (err) {
    throw toTraceHttpError(err)
  }
})
