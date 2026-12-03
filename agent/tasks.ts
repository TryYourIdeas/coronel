import { randomUUID } from 'node:crypto'
import { runLoop, type LoopTool } from './loop.ts'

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
}

export const taskToolDefs: LoopTool[] = [
  {
    name: 'spawn_task',
    description: 'Run an asynchronous subagent with its own isolated context to execute a self-contained piece of work (e.g. decomposing a large epic). Returns a task_id immediately; collect the outcome later with get_task_result. The subagent returns only its final result text.',
    input_schema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'Complete, self-contained instructions for the subagent. It sees nothing else — include all ids and context it needs.' },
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

export function startSubagent(prompt: string, ctx: SubagentContext): string {
  const id = randomUUID()
  const label = `subagent:${id.slice(0, 8)}`
  tasks.set(id, { id, prompt, status: 'pending', startedAt: new Date().toISOString() })
  console.log(`[${label}] spawned: ${prompt.slice(0, 200)}`)

  runLoop({ label, system: ctx.system, user: prompt, tools: ctx.tools, execute: ctx.execute })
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
      return JSON.stringify({ task_id: startSubagent(prompt, ctx), note: 'Subagent started; poll get_task_result.' })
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
