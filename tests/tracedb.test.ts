import { beforeEach, describe, expect, it, vi } from 'vitest'

const pool = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('pg', () => ({ Pool: vi.fn(function () { return pool }) }))

let tracedb: typeof import('../server/utils/tracedb')

beforeEach(async () => {
  vi.clearAllMocks()
  pool.query.mockResolvedValue({ rows: [], rowCount: 1 })
  process.env.DATABASE_URL = 'postgres://test:test@localhost:5432/test'
  vi.resetModules()
  tracedb = await import('../server/utils/tracedb')
  // Prime the one-shot schema creation so each test only sees its own queries.
  await tracedb.ensureTraceSchema()
  vi.clearAllMocks()
  pool.query.mockResolvedValue({ rows: [], rowCount: 1 })
})

function queries(): string[] {
  return pool.query.mock.calls.map(c => String(c[0]))
}

describe('ensureTraceSchema', () => {
  it('creates traces and messages tables idempotently, only once', async () => {
    vi.resetModules()
    const fresh = await import('../server/utils/tracedb')
    vi.clearAllMocks()
    pool.query.mockResolvedValue({ rows: [], rowCount: 0 })

    await fresh.ensureTraceSchema()
    await fresh.ensureTraceSchema()

    // one pooled multi-statement call, not repeated on the second invocation
    expect(pool.query).toHaveBeenCalledTimes(1)
    const ddl = queries().join('\n')
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS traces')
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS messages')
    expect(ddl).toContain('created_at')
    // upgrade path for databases created before token usage existed
    expect(ddl).toContain('ADD COLUMN IF NOT EXISTS usage')
    expect(ddl).toContain('ADD COLUMN IF NOT EXISTS total_tokens')
  })

  it('retries after a failed attempt instead of caching the failure', async () => {
    vi.resetModules()
    const fresh = await import('../server/utils/tracedb')

    pool.query.mockRejectedValueOnce(new Error('down'))
    await expect(fresh.ensureTraceSchema()).rejects.toThrow('down')

    pool.query.mockResolvedValueOnce({ rows: [], rowCount: 0 })
    await expect(fresh.ensureTraceSchema()).resolves.toBeUndefined()
  })
})

describe('createTrace', () => {
  it('inserts the trace and its initial message at seq 0 and returns the id', async () => {
    const id = await tracedb.createTrace({ agent: 'event-agent', label: 'main', initialMessage: 'an event' })

    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
    const [traceCall, messageCall] = pool.query.mock.calls
    expect(String(traceCall[0])).toContain('INSERT INTO traces')
    expect(String(messageCall[0])).toContain('INSERT INTO messages')
    expect(messageCall[1]).toEqual(expect.arrayContaining([id, 0, 'initial']))
  })

  it('honours a provided id', async () => {
    const id = await tracedb.createTrace({ id: 'fixed-id', agent: 'a', label: '', initialMessage: 'x' })
    expect(id).toBe('fixed-id')
  })
})

describe('appendMessage', () => {
  it('inserts with a server-computed next seq and JSON payload', async () => {
    await tracedb.appendMessage('trace-1', { kind: 'tool_call', role: 'assistant', content: 'mcp__get_story', payload: { a: 1 } })

    const sql = queries().at(-1)!
    expect(sql).toContain('INSERT INTO messages')
    expect(sql).toContain('COALESCE(MAX(seq)')
    const params = pool.query.mock.calls.at(-1)![1] as any[]
    expect(params).toEqual(expect.arrayContaining(['trace-1', 'tool_call', 'assistant', 'mcp__get_story']))
    // payload passed as serialized JSON for the JSONB column
    expect(params.some(p => typeof p === 'string' && p.includes('"a"'))).toBe(true)
  })

  it('rejects unknown message kinds', async () => {
    await expect(tracedb.appendMessage('trace-1', { kind: 'bogus' as any, content: 'x' }))
      .rejects.toMatchObject({ statusCode: 400 })
  })

  it('accepts the reasoning kind and persists per-message usage', async () => {
    await tracedb.appendMessage('trace-1', {
      kind: 'reasoning',
      role: 'assistant',
      content: 'thinking…',
      usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
    })
    const params = pool.query.mock.calls.at(-1)![1] as any[]
    expect(params).toContain('reasoning')
    expect(params.some(p => typeof p === 'string' && p.includes('input_tokens'))).toBe(true)
  })
})

describe('finishTrace', () => {
  it('appends the end-turn message and marks the trace finished', async () => {
    const ok = await tracedb.finishTrace('trace-1', 'finished', 'final reply')

    expect(ok).toBe(true)
    const all = queries().join('\n')
    expect(all).toContain('INSERT INTO messages')
    expect(all).toContain('UPDATE traces')
    expect(all).toContain('finished_at')
    const params = pool.query.mock.calls.map(c => (c[1] as any[]) ?? []).flat()
    expect(params).toContain('end_turn')
    expect(params).toContain('final reply')
  })

  it('finishes without an end message', async () => {
    await tracedb.finishTrace('trace-1', 'error')
    const all = queries().join('\n')
    expect(all).not.toContain('end_turn')
    expect(all).toContain('UPDATE traces')
  })

  it('returns false for an unknown trace', async () => {
    pool.query.mockResolvedValue({ rows: [], rowCount: 0 })
    expect(await tracedb.finishTrace('missing', 'finished')).toBe(false)
  })

  it('stores aggregated token totals when provided', async () => {
    await tracedb.finishTrace('trace-1', 'finished', 'reply', {
      inputTokens: 100,
      outputTokens: 50,
      totalTokens: 150,
      modelCalls: 3,
    })
    const updateCall = pool.query.mock.calls.find(c => String(c[0]).includes('UPDATE traces'))!
    expect(String(updateCall[0])).toContain('total_tokens')
    expect(String(updateCall[0])).toContain('model_calls')
    expect(updateCall[1]).toEqual(expect.arrayContaining([100, 50, 150, 3]))
  })
})

describe('reads', () => {
  it('lists traces newest first with the initial message joined at seq 0', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 'trace-1', initial_message: 'hi' }], rowCount: 1 })
    const rows = await tracedb.listTraces(25)

    expect(rows).toHaveLength(1)
    const [sql, params] = pool.query.mock.calls.at(-1)!
    expect(String(sql)).toContain('FROM traces')
    expect(String(sql)).toContain('LEFT JOIN messages')
    expect(String(sql)).toContain('ORDER BY t.created_at DESC')
    expect(params).toEqual([25])
  })

  it('returns a trace with its messages ordered by seq, or null when missing', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 'trace-1', agent: 'event-agent' }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ seq: 0 }, { seq: 1 }], rowCount: 2 })
    const found = await tracedb.getTrace('trace-1')
    expect(found!.trace.id).toBe('trace-1')
    expect(found!.messages).toHaveLength(2)
    expect(queries().at(-1)).toContain('ORDER BY seq')

    pool.query.mockResolvedValueOnce({ rows: [], rowCount: 0 })
    expect(await tracedb.getTrace('missing')).toBeNull()
  })
})
