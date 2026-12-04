import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHttpTraceSink } from '../agent/trace'

let requests: { url: string, init: any }[]
let responses: Array<{ ok: boolean, status: number, body?: any } | Error>

function mockFetch() {
  return vi.fn(async (url: string, init: any) => {
    requests.push({ url: String(url), init })
    const next = responses.shift()
    if (next instanceof Error) throw next
    return {
      ok: next?.ok ?? true,
      status: next?.status ?? 200,
      json: async () => next?.body ?? {},
    }
  })
}

beforeEach(() => {
  requests = []
  responses = []
  vi.stubGlobal('fetch', mockFetch())
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('createHttpTraceSink', () => {
  it('creates the trace with the initial message and the agent source header', async () => {
    responses.push({ ok: true, status: 200, body: { id: 'trace-1' } })
    const sink = createHttpTraceSink('http://planner:3100')

    sink.create('event-agent', 'main', 'the event happened')
    await sink.flush()

    expect(requests).toHaveLength(1)
    expect(requests[0].url).toBe('http://planner:3100/api/traces')
    expect(requests[0].init.method).toBe('POST')
    expect(requests[0].init.headers['x-planner-source']).toBe('agent')
    expect(JSON.parse(requests[0].init.body)).toEqual({
      agent: 'event-agent',
      label: 'main',
      initialMessage: 'the event happened',
    })
  })

  it('appends messages in call order against the created trace id, then finishes', async () => {
    responses.push({ ok: true, status: 200, body: { id: 'trace-1' } })
    const sink = createHttpTraceSink('http://planner:3100')

    sink.create('event-agent', 'main', 'first')
    sink.append('agent', 'assistant', 'thinking out loud')
    sink.append('tool_call', 'assistant', 'mcp__get_story', { input: { storyId: 's1' } })
    sink.append('tool_result', 'tool', '{"ok":true}')
    sink.finish('finished', 'all done')
    await sink.flush()

    expect(requests.map(r => `${r.init.method} ${new URL(r.url).pathname}`)).toEqual([
      'POST /api/traces',
      'POST /api/traces/trace-1/messages',
      'POST /api/traces/trace-1/messages',
      'POST /api/traces/trace-1/messages',
      'PATCH /api/traces/trace-1',
    ])
    expect(JSON.parse(requests[2].init.body)).toEqual({
      kind: 'tool_call',
      role: 'assistant',
      content: 'mcp__get_story',
      payload: { input: { storyId: 's1' } },
    })
    expect(JSON.parse(requests[4].init.body)).toEqual({ status: 'finished', endMessage: 'all done' })
  })

  it('goes silent without throwing when trace creation fails', async () => {
    responses.push(new Error('connect ECONNREFUSED'))
    const sink = createHttpTraceSink('http://planner:3100')

    sink.create('event-agent', 'main', 'first')
    sink.append('agent', 'assistant', 'ignored')
    sink.finish('finished', 'ignored too')
    await sink.flush()

    expect(requests).toHaveLength(1)
    expect(console.warn).toHaveBeenCalled()
  })

  it('keeps the run alive when a single append fails', async () => {
    responses.push(
      { ok: true, status: 200, body: { id: 'trace-1' } },
      { ok: false, status: 500 },
      { ok: true, status: 200 },
    )
    const sink = createHttpTraceSink('http://planner:3100')

    sink.create('event-agent', 'main', 'first')
    sink.append('agent', 'assistant', 'this one fails to persist')
    sink.finish('finished', 'done anyway')
    await sink.flush()

    expect(requests).toHaveLength(3)
    expect(requests[2].init.method).toBe('PATCH')
  })

  it('does nothing before create is called', async () => {
    const sink = createHttpTraceSink('http://planner:3100')
    sink.append('agent', 'assistant', 'orphan')
    sink.finish('finished')
    await sink.flush()
    expect(requests).toHaveLength(0)
  })

  it('passes per-message usage and run totals through to the API', async () => {
    responses.push({ ok: true, status: 200, body: { id: 'trace-1' } })
    const sink = createHttpTraceSink('http://planner:3100')

    sink.create('event-agent', 'main', 'first')
    sink.append('tool_call', 'assistant', 'mcp__get_story', { input: {} }, { input_tokens: 10, output_tokens: 5, total_tokens: 15 })
    sink.append('reasoning', 'assistant', 'because reasons')
    sink.finish('finished', 'done', { inputTokens: 100, outputTokens: 50, totalTokens: 150, modelCalls: 3 })
    await sink.flush()

    const appendBodies = requests.filter(r => r.url.endsWith('/messages')).map(r => JSON.parse(r.init.body))
    expect(appendBodies[0].usage).toEqual({ input_tokens: 10, output_tokens: 5, total_tokens: 15 })
    expect(appendBodies[1].usage).toBeUndefined()
    expect(JSON.parse(requests.at(-1)!.init.body)).toEqual({
      status: 'finished',
      endMessage: 'done',
      totals: { inputTokens: 100, outputTokens: 50, totalTokens: 150, modelCalls: 3 },
    })
  })
})
