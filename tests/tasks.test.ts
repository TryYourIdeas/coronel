import { describe, expect, it, vi } from 'vitest'
import type { SubagentDef } from '../agent/subagents'

const runLoop = vi.hoisted(() => vi.fn())
vi.mock('../agent/loop.ts', () => ({ runLoop }))

const { executeTaskTool } = await import('../agent/tasks.ts')

function def(overrides: Partial<SubagentDef> = {}): SubagentDef {
  return {
    name: 'worker',
    description: 'does work',
    version: '1.0.0',
    file: '/nonexistent.afm.md',
    ...overrides,
  }
}

function ctx(subagents: SubagentDef[]) {
  return { tools: [], system: 'GENERIC FALLBACK', execute: async () => '', subagents }
}

vi.mock('../agent/subagents.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../agent/subagents.ts')>()
  return {
    ...original,
    // Avoid touching the filesystem: the body is what matters here.
    loadSubagentBody: (d: SubagentDef) => `BODY OF ${d.name}`,
  }
})

describe('spawn_task with subagents', () => {
  it('rejects an unknown subagent name listing the available ones', () => {
    const result = JSON.parse(executeTaskTool('spawn_task', { prompt: 'x', subagent: 'nope' }, ctx([def({ name: 'worker' })])))
    expect(result.error).toContain('Unknown subagent "nope"')
    expect(result.error).toContain('worker')
    expect(runLoop).not.toHaveBeenCalled()
  })

  it('runs a named subagent with its AFM body as system prompt and its execution limits', async () => {
    runLoop.mockResolvedValue({ reply: 'result text', steps: 1, toolCalls: [] })
    const context = ctx([def({ name: 'worker', maxIterations: 7, model: 'small-model' })])

    const spawned = JSON.parse(executeTaskTool('spawn_task', { prompt: 'do it', subagent: 'worker' }, context))
    expect(spawned.task_id).toBeTruthy()

    await new Promise(r => setTimeout(r, 10))
    expect(runLoop).toHaveBeenCalledWith(expect.objectContaining({
      system: expect.stringContaining('BODY OF worker'),
      maxSteps: 7,
      model: 'small-model',
      user: 'do it',
    }))

    const result = JSON.parse(executeTaskTool('get_task_result', { task_id: spawned.task_id }, context))
    expect(result).toEqual({ task_id: spawned.task_id, status: 'done', result: 'result text' })
  })

  it('defaults to the general-purpose definition when no subagent is named', async () => {
    runLoop.mockResolvedValue({ reply: 'ok', steps: 1, toolCalls: [] })
    const context = ctx([def({ name: 'general-purpose' }), def({ name: 'other' })])

    executeTaskTool('spawn_task', { prompt: 'p' }, context)

    await new Promise(r => setTimeout(r, 10))
    expect(runLoop.mock.calls.at(-1)[0].system).toContain('BODY OF general-purpose')
  })

  it('falls back to the generic subagent prompt when no definition applies', async () => {
    runLoop.mockResolvedValue({ reply: 'ok', steps: 1, toolCalls: [] })
    const context = ctx([])

    executeTaskTool('spawn_task', { prompt: 'p' }, context)

    await new Promise(r => setTimeout(r, 10))
    expect(runLoop.mock.calls.at(-1)[0].system).toBe('GENERIC FALLBACK')
  })

  it('still requires a prompt', () => {
    const result = JSON.parse(executeTaskTool('spawn_task', { subagent: 'worker' }, ctx([def()])))
    expect(result.error).toContain('prompt is required')
  })
})
