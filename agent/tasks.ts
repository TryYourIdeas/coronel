import { randomUUID } from 'node:crypto'
import { runLoop, type LoopTool } from './loop.ts'
import { loadSubagentBody, type SubagentDef } from './subagents.ts'
import type { TraceSink } from './trace.ts'

export interface SubTask {
  id: string
  prompt: string
  status: 'pending' | 'done' | 'error'
  result?: string
  error?: string
  startedAt: string
  finishedAt?: string
}

const tasks = new Map<string, SubTask>()

export interface SubagentContext {
  tools: LoopTool[]
  system: string
  execute: (name: string, input: Record<string, any>) => Promise<string>
  subagents?: SubagentDef[]
  createSink?: () => TraceSink
  // Live runtime context (planner facts, skill and subagent indexes) appended
  // to AFM-defined subagent prompts so they can see what is installed.
  context?: string
}

export interface SpawnOverrides {
  system?: string
  maxSteps?: number
  model?: string
  name?: string
}

// Appended to every AFM-defined subagent body so the delegation contract
// holds regardless of what the definition file says.
const RETURN_CONTRACT = 'Your final text reply is the ONLY thing returned to the delegating agent: a concise summary of what you changed or found (ids and titles), under 150 words.'

export const taskToolDefs: LoopTool[] = [
  {
    name: 'spawn_task',
    description: 'Run an asynchronous subagent with its own isolated context to execute a self-contained piece of work (e.g. decomposing a large epic). Optionally target one of the available subagents by name (see system prompt); omit to use the general-purpose worker. Returns a task_id immediately; collect the outcome later with get_task_result. The subagent returns only its final result text.',
    input_schema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'Complete, self-contained instructions for the subagent. It sees nothing else — include all ids and context it needs.' },
        subagent: { type: 'string', description: 'Optional name of an available subagent definition to run the task with.' },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'get_task_result',
    description: 'Get the status and final result of a subagent task. Status is pending, done or error; only the subagent\'s final result text is returned, not its internal context.',
    input_schema: {
      type: 'object',
      properties: {
        task_id: { type: 'string' },
      },
      required: ['task_id'],
    },
  },
  {
    name: 'list_tasks',
    description: 'List all subagent tasks with their ids, statuses and prompts (truncated).',
    input_schema: { type: 'object', properties: {} },
  },
]

export function startSubagent(prompt: string, ctx: SubagentContext, overrides: SpawnOverrides = {}): string {
  const id = randomUUID()
  const name = overrides.name ?? 'generic'
  const label = `subagent:${name}:${id.slice(0, 8)}`
  tasks.set(id, { id, prompt, status: 'pending', startedAt: new Date().toISOString() })
  console.log(`[${label}] spawned: ${prompt.slice(0, 200)}`)

  runLoop({
    label,
    system: overrides.system ?? ctx.system,
    user: prompt,
    tools: ctx.tools,
    execute: ctx.execute,
    maxSteps: overrides.maxSteps,
    model: overrides.model,
    tracer: ctx.createSink?.(),
    traceAgent: `subagent:${name}`,
  })
    .then((r) => {
      const task = tasks.get(id)!
      task.status = 'done'
      task.result = r.reply
      task.finishedAt = new Date().toISOString()
      console.log(`[${label}] done: ${r.reply.slice(0, 300)}`)
    })
    .catch((err: any) => {
      const task = tasks.get(id)!
      task.status = 'error'
      task.error = err?.message || String(err)
      task.finishedAt = new Date().toISOString()
      console.log(`[${label}] error: ${task.error}`)
    })

  return id
}

export function executeTaskTool(name: string, input: Record<string, any>, ctx: SubagentContext): string {
  switch (name) {
    case 'spawn_task': {
      const prompt = input.prompt
      if (typeof prompt !== 'string' || !prompt.trim()) return JSON.stringify({ error: 'prompt is required' })
      const defs = ctx.subagents ?? []
      const requested = typeof input.subagent === 'string' && input.subagent.trim() ? input.subagent.trim() : undefined
      let chosen: SubagentDef | undefined
      if (requested) {
        chosen = defs.find(d => d.name === requested)
        if (!chosen) {
          return JSON.stringify({ error: `Unknown subagent "${requested}". Available: ${defs.map(d => d.name).join(', ') || 'none'}` })
        }
      }
      else {
        chosen = defs.find(d => d.name === 'general-purpose')
      }
      const overrides: SpawnOverrides = chosen
        ? {
            system: [loadSubagentBody(chosen), RETURN_CONTRACT, ctx.context].filter(Boolean).join('\n\n'),
            maxSteps: chosen.maxIterations,
            model: chosen.model,
            name: chosen.name,
          }
        : {}
      return JSON.stringify({ task_id: startSubagent(prompt, ctx, overrides), note: 'Subagent started; poll get_task_result.' })
    }
    case 'get_task_result': {
      const task = tasks.get(String(input.task_id))
      if (!task) return JSON.stringify({ error: `Unknown task_id "${String(input.task_id)}"` })
      return JSON.stringify({
        task_id: task.id,
        status: task.status,
        ...(task.status === 'done' ? { result: task.result } : {}),
        ...(task.status === 'error' ? { error: task.error } : {}),
      })
    }
    case 'list_tasks': {
      return JSON.stringify([...tasks.values()].map(t => ({
        task_id: t.id,
        status: t.status,
        prompt: t.prompt.slice(0, 120),
      })))
    }
    default:
      return JSON.stringify({ error: `Unknown task tool: ${name}` })
  }
}
