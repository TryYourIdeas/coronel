import Anthropic from '@anthropic-ai/sdk'
import { config } from './config.ts'
import type { TraceSink } from './trace.ts'

let client: Anthropic | null = null

function getClient(): Anthropic {
  if (!client) client = new Anthropic({ apiKey: config.apiKey, baseURL: config.baseURL })
  return client
}

export interface LoopTool {
  name: string
  description: string
  input_schema: Record<string, unknown>
}

export interface LoopOptions {
  label: string
  system: string
  user: string
  tools: LoopTool[]
  execute: (name: string, input: Record<string, any>) => Promise<string>
  maxSteps?: number
  model?: string
  tracer?: TraceSink
  traceAgent?: string
}

export interface LoopResult {
  reply: string
  steps: number
  toolCalls: string[]
}

export async function runLoop(opts: LoopOptions): Promise<LoopResult> {
  const messages: Anthropic.MessageParam[] = [{ role: 'user', content: opts.user }]
  const toolCalls: string[] = []
  const maxSteps = opts.maxSteps ?? config.maxToolSteps
  const tracer = opts.tracer
  const totals = { inputTokens: 0, outputTokens: 0, totalTokens: 0, modelCalls: 0 }
  tracer?.create(opts.traceAgent ?? opts.label, opts.label, opts.user)

  try {
    for (let step = 0; step < maxSteps; step++) {
      const response = await getClient().messages.create({
        model: opts.model ?? config.model,
        max_tokens: 2048,
        system: opts.system,
        tools: opts.tools as Anthropic.Tool[],
        messages,
      })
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
          .filter((b): b is Anthropic.TextBlock => b.type === 'text')
          .map(b => b.text)
          .join('\n')
          .trim()
        const final = reply || 'Done.'
        tracer?.finish('finished', final, totals)
        return { reply: final, steps: step + 1, toolCalls }
      }

      const toolResults: Anthropic.ToolResultBlockParam[] = []
      for (const block of response.content) {
        if (block.type === 'text' && block.text.trim()) {
          tracer?.append('agent', 'assistant', block.text, undefined, messageUsage)
          continue
        }
        if ((block as any).type === 'thinking' && (block as any).thinking?.trim()) {
          tracer?.append('reasoning', 'assistant', (block as any).thinking, undefined, messageUsage)
          continue
        }
        if (block.type !== 'tool_use') continue
        const input = (block.input ?? {}) as Record<string, any>
        toolCalls.push(block.name)
        console.log(`[${opts.label}] tool ${block.name} ${JSON.stringify(input).slice(0, 300)}`)
        tracer?.append('tool_call', 'assistant', block.name, { tool_use_id: block.id, input }, messageUsage)
        let content: string
        try {
          content = await opts.execute(block.name, input)
        }
        catch (err: any) {
          content = JSON.stringify({ error: err?.message || String(err) })
        }
        console.log(`[${opts.label}] result ${content.slice(0, 300)}`)
        tracer?.append('tool_result', 'tool', content, { tool_use_id: block.id, name: block.name })
        toolResults.push({ type: 'tool_result', tool_use_id: block.id, content })
      }
      messages.push({ role: 'user', content: toolResults })
    }

    const stopped = `Stopped after ${maxSteps} tool steps; some changes may have been applied.`
    tracer?.finish('error', stopped, totals)
    return { reply: stopped, steps: maxSteps, toolCalls }
  }
  catch (err: any) {
    const message = err?.message || String(err)
    tracer?.append('error', 'system', message)
    tracer?.finish('error', message, totals)
    throw err
  }
}
