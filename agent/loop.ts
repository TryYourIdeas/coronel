import Anthropic from '@anthropic-ai/sdk'
import { config } from './config.ts'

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

  for (let step = 0; step < maxSteps; step++) {
    const response = await getClient().messages.create({
      model: config.model,
      max_tokens: 2048,
      system: opts.system,
      tools: opts.tools as Anthropic.Tool[],
      messages,
    })
    messages.push({ role: 'assistant', content: response.content })

    if (response.stop_reason !== 'tool_use') {
      const reply = response.content
        .filter((b): b is Anthropic.TextBlock => b.type === 'text')
        .map(b => b.text)
        .join('\n')
        .trim()
      return { reply: reply || 'Done.', steps: step + 1, toolCalls }
    }

    const toolResults: Anthropic.ToolResultBlockParam[] = []
    for (const block of response.content) {
      if (block.type !== 'tool_use') continue
      const input = (block.input ?? {}) as Record<string, any>
      toolCalls.push(block.name)
      console.log(`[${opts.label}] tool ${block.name} ${JSON.stringify(input).slice(0, 300)}`)
      let content: string
      try {
        content = await opts.execute(block.name, input)
      }
      catch (err: any) {
        content = JSON.stringify({ error: err?.message || String(err) })
      }
      console.log(`[${opts.label}] result ${content.slice(0, 300)}`)
      toolResults.push({ type: 'tool_result', tool_use_id: block.id, content })
    }
    messages.push({ role: 'user', content: toolResults })
  }

  return {
    reply: `Stopped after ${maxSteps} tool steps; some changes may have been applied.`,
    steps: maxSteps,
    toolCalls,
  }
}
