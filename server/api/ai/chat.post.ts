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
  const system = buildSystemPrompt(context, tools.map(t => t.name))
  const actions: AiActions = { formUpdates: [], dataChanges: [] }

  context.children ??= []
  context.forms ??= {}

  const messages: any[] = incoming
    .filter((m: any) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content)
    .map((m: any) => ({ role: m.role, content: m.content }))

  // Trace persistence is best-effort and serialized so message order (seq) is
  // stable; a failing database must never break the chat itself.
  let traceId: string | null = null
  let traceChain: Promise<void> = Promise.resolve()
  const traceStep = (fn: () => Promise<unknown>) => {
    traceChain = traceChain.then(fn).catch((err: any) => {
      console.error('[traces] ai-chat persistence failure:', err?.message || err)
    }) as Promise<void>
  }
  try {
    traceId = await createTrace({
      agent: 'ai-chat',
      label: `${context.kind}:${context.entity?.id ?? ''}`,
      initialMessage: String(messages[messages.length - 1]?.content ?? ''),
    })
  }
  catch (err: any) {
    console.error('[traces] ai-chat trace creation failed:', err?.message || err)
  }
  const traceAppend = (kind: string, role: string, content: string, payload?: unknown, usage?: unknown) => {
    const id = traceId
    if (!id) return
    traceStep(() => appendMessage(id, { kind, role, content, payload, usage }))
  }
  const traceFinish = (status: 'finished' | 'error', endMessage?: string) => {
    const id = traceId
    if (!id) return
    traceStep(() => finishTrace(id, status, endMessage, {
      inputTokens: totals.inputTokens,
      outputTokens: totals.outputTokens,
      totalTokens: totals.totalTokens,
      modelCalls: totals.modelCalls,
    }))
  }
  const totals = { inputTokens: 0, outputTokens: 0, totalTokens: 0, modelCalls: 0 }

  for (let step = 0; step < MAX_TOOL_STEPS; step++) {
    let response
    try {
      response = await client.messages.create({ model, max_tokens: 1024, system, tools, messages })
    }
    catch (error: any) {
      traceFinish('error', error?.message || String(error))
      throw createError({ statusCode: 502, statusMessage: `AI request failed: ${error?.message || error}` })
    }

    messages.push({ role: 'assistant', content: response.content })

    const usage = (response as any).usage
    let messageUsage: { input_tokens: number, output_tokens: number, total_tokens: number } | undefined
    if (usage) {
      const input = usage.input_tokens ?? 0
      const output = usage.output_tokens ?? 0
      totals.modelCalls += 1
      totals.inputTokens += input
      totals.outputTokens += output
      totals.totalTokens += input + output
      messageUsage = { input_tokens: input, output_tokens: output, total_tokens: input + output }
    }

    if (response.stop_reason !== 'tool_use') {
      const reply = response.content
        .filter((block: any) => block.type === 'text')
        .map((block: any) => block.text)
        .join('\n')
        .trim()
      traceFinish('finished', reply || 'Done.')
      return { reply: reply || 'Done.', ...actions }
    }

    for (const block of response.content) {
      if ((block as any).type === 'text' && (block as any).text?.trim()) {
        traceAppend('agent', 'assistant', (block as any).text, undefined, messageUsage)
      }
      if ((block as any).type === 'thinking' && (block as any).thinking?.trim()) {
        traceAppend('reasoning', 'assistant', (block as any).thinking, undefined, messageUsage)
      }
    }
    const toolResults: any[] = []
    for (const block of response.content) {
      if ((block as any).type !== 'tool_use') continue
      traceAppend('tool_call', 'assistant', (block as any).name, { tool_use_id: (block as any).id, input: (block as any).input ?? {} }, messageUsage)
      // Sequential: tool calls can touch the same rows, and the order of the
      // tool_result blocks must match the model's tool_use blocks.
      const content = await runWithSource('ai-chat', () => executeTool((block as any).name, (block as any).input ?? {}, context, actions))
      traceAppend('tool_result', 'tool', content, { tool_use_id: (block as any).id, name: (block as any).name })
      toolResults.push({
        type: 'tool_result' as const,
        tool_use_id: (block as any).id,
        content,
      })
    }
    messages.push({ role: 'user', content: toolResults })
  }

  traceFinish('error', `Stopped after ${MAX_TOOL_STEPS} tool steps`)
  return { reply: 'I stopped after several steps; some changes may have been applied.', ...actions }
})
