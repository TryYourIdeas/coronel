import { randomUUID } from 'node:crypto'
import { Pool } from 'pg'

// PostgreSQL is the trace store; the Nitro server is its only writer/reader.
// Agent containers post traces through the REST API (see agent/trace.ts).
let pool: Pool | null = null

function tracePool(): Pool {
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL || 'postgres://planner:planner@localhost:5432/planner',
      max: 5,
    })
  }
  return pool
}

let schemaReady: Promise<void> | null = null

export function ensureTraceSchema(): Promise<void> {
  schemaReady ??= tracePool()
    .query(`
      CREATE TABLE IF NOT EXISTS traces (
        id TEXT PRIMARY KEY,
        agent TEXT NOT NULL,
        label TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'running',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        finished_at TIMESTAMPTZ,
        total_input_tokens BIGINT,
        total_output_tokens BIGINT,
        total_tokens BIGINT,
        model_calls INTEGER
      );
      CREATE TABLE IF NOT EXISTS messages (
        id BIGSERIAL PRIMARY KEY,
        trace_id TEXT NOT NULL REFERENCES traces(id) ON DELETE CASCADE,
        seq INTEGER NOT NULL,
        kind TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL DEFAULT '',
        payload JSONB,
        usage JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (trace_id, seq)
      );
      CREATE INDEX IF NOT EXISTS messages_trace_seq ON messages (trace_id, seq);
      CREATE INDEX IF NOT EXISTS traces_created ON traces (created_at DESC);
      -- upgrade path for databases created before token usage existed
      ALTER TABLE traces ADD COLUMN IF NOT EXISTS total_input_tokens BIGINT;
      ALTER TABLE traces ADD COLUMN IF NOT EXISTS total_output_tokens BIGINT;
      ALTER TABLE traces ADD COLUMN IF NOT EXISTS total_tokens BIGINT;
      ALTER TABLE traces ADD COLUMN IF NOT EXISTS model_calls INTEGER;
      ALTER TABLE messages ADD COLUMN IF NOT EXISTS usage JSONB;
    `)
    .then(() => undefined)
    .catch((err) => {
      schemaReady = null
      throw err
    })
  return schemaReady
}

const KINDS = new Set(['initial', 'agent', 'reasoning', 'tool_call', 'tool_result', 'end_turn', 'error'])
const STATUSES = new Set(['running', 'finished', 'error'])

export interface TraceTotals {
  inputTokens?: number
  outputTokens?: number
  totalTokens?: number
  modelCalls?: number
}

// Maps driver/infra failures to 503 while passing through h3 errors (400/404).
export function toTraceHttpError(err: any) {
  if (err?.statusCode) return err
  console.error('[traces] database failure:', err?.message || err)
  return createError({ statusCode: 503, statusMessage: 'Trace database unavailable' })
}

export interface NewTrace {
  id?: string
  agent: string
  label?: string
  initialMessage: string
}

export async function createTrace(input: NewTrace): Promise<string> {
  await ensureTraceSchema()
  const id = input.id || randomUUID()
  await tracePool().query(
    'INSERT INTO traces (id, agent, label, status) VALUES ($1, $2, $3, $4)',
    [id, input.agent, input.label ?? '', 'running'],
  )
  await tracePool().query(
    'INSERT INTO messages (trace_id, seq, kind, role, content) VALUES ($1, $2, $3, $4, $5)',
    [id, 0, 'initial', 'user', input.initialMessage],
  )
  return id
}

export interface NewMessage {
  kind: string
  role?: string
  content?: string
  payload?: unknown
  usage?: unknown
}

export async function appendMessage(traceId: string, message: NewMessage): Promise<void> {
  await ensureTraceSchema()
  if (!KINDS.has(message.kind)) {
    throw createError({ statusCode: 400, statusMessage: `Invalid message kind: ${message.kind}` })
  }
  await tracePool().query(
    `INSERT INTO messages (trace_id, seq, kind, role, content, payload, usage)
     SELECT $1, COALESCE(MAX(seq), -1) + 1, $2, $3, $4, $5, $6 FROM messages WHERE trace_id = $1`,
    [
      traceId,
      message.kind,
      message.role ?? '',
      message.content ?? '',
      message.payload !== undefined ? JSON.stringify(message.payload) : null,
      message.usage !== undefined ? JSON.stringify(message.usage) : null,
    ],
  )
}

export async function finishTrace(traceId: string, status: string, endMessage?: string, totals?: TraceTotals): Promise<boolean> {
  await ensureTraceSchema()
  if (!STATUSES.has(status)) {
    throw createError({ statusCode: 400, statusMessage: `Invalid trace status: ${status}` })
  }
  if (endMessage !== undefined && endMessage !== '') {
    await appendMessage(traceId, { kind: 'end_turn', role: 'assistant', content: endMessage })
  }
  const result = await tracePool().query(
    `UPDATE traces SET status = $2, finished_at = now(),
       total_input_tokens = COALESCE($3, total_input_tokens),
       total_output_tokens = COALESCE($4, total_output_tokens),
       total_tokens = COALESCE($5, total_tokens),
       model_calls = COALESCE($6, model_calls)
     WHERE id = $1`,
    [
      traceId,
      status,
      totals?.inputTokens ?? null,
      totals?.outputTokens ?? null,
      totals?.totalTokens ?? null,
      totals?.modelCalls ?? null,
    ],
  )
  return (result.rowCount ?? 0) > 0
}

export async function listTraces(limit = 50): Promise<any[]> {
  await ensureTraceSchema()
  const result = await tracePool().query(
    `SELECT t.id, t.agent, t.label, t.status, t.created_at, t.finished_at,
            t.total_input_tokens, t.total_output_tokens, t.total_tokens, t.model_calls,
            m.content AS initial_message
     FROM traces t
     LEFT JOIN messages m ON m.trace_id = t.id AND m.seq = 0
     ORDER BY t.created_at DESC
     LIMIT $1`,
    [limit],
  )
  return result.rows
}

export async function getTrace(traceId: string): Promise<{ trace: any, messages: any[] } | null> {
  await ensureTraceSchema()
  const traceResult = await tracePool().query(
    `SELECT id, agent, label, status, created_at, finished_at,
            total_input_tokens, total_output_tokens, total_tokens, model_calls
     FROM traces WHERE id = $1`,
    [traceId],
  )
  if (traceResult.rows.length === 0) return null
  const messageResult = await tracePool().query(
    'SELECT seq, kind, role, content, payload, usage, created_at FROM messages WHERE trace_id = $1 ORDER BY seq',
    [traceId],
  )
  return { trace: traceResult.rows[0], messages: messageResult.rows }
}
