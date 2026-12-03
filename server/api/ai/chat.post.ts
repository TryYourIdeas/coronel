import type { AiActions, AiContext } from '../../utils/ai'

const MAX_TOOL_STEPS = 8

export default defineEventHandler(async (event) => {
  const body = await readBody(event)
  const context = body?.context as AiContext | undefined
  const incoming = Array.isArray(body?.messages) ? body.messages : []

  if (!context?.kind || !context?.entity?.id) {
    throw createError({ statusCode: 400, statusMessage: 'Request needs a context (kind + entity) of the page on screen' })
  }
  if (!incoming.length || incoming[incoming.length - 1]?.role !== 'user') {
    throw createError({ statusCode: 400, statusMessage: 'messages must be a non-empty conversation ending with a user message' })
  }

  const client = getAnthropicClient()
  const model = aiModel()
  const tools = buildTools(context)
  const system = buildSystemPrompt(context)
  const actions: AiActions = { formUpdates: [], dataChanges: [] }

  context.children ??= []
  context.forms ??= {}

  const messages: any[] = incoming
    .filter((m: any) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content)
    .map((m: any) => ({ role: m.role, content: m.content }))

  for (let step = 0; step < MAX_TOOL_STEPS; step++) {
    let response
    try {
      response = await client.messages.create({ model, max_tokens: 1024, system, tools, messages })
    }
    catch (error: any) {
      throw createError({ statusCode: 502, statusMessage: `AI request failed: ${error?.message || error}` })
    }

    messages.push({ role: 'assistant', content: response.content })

    if (response.stop_reason !== 'tool_use') {
      const reply = response.content
        .filter((block: any) => block.type === 'text')
        .map((block: any) => block.text)
        .join('\n')
        .trim()
      return { reply: reply || 'Done.', ...actions }
    }

    const toolResults = response.content
      .filter((block: any) => block.type === 'tool_use')
      .map((block: any) => ({
        type: 'tool_result' as const,
        tool_use_id: block.id,
        content: runWithSource('ai-chat', () => executeTool(block.name, block.input ?? {}, context, actions)),
      }))
    messages.push({ role: 'user', content: toolResults })
  }

  return { reply: 'I stopped after several steps; some changes may have been applied.', ...actions }
})
