// Fire-and-forget trace writer: posts the run's message sequence to the
// planner REST API (single writer to PostgreSQL). Ordered via an internal
// promise chain; every failure is logged once and never breaks the run.
export type TraceFinishStatus = 'finished' | 'error'

export interface TraceUsage {
  input_tokens?: number
  output_tokens?: number
  total_tokens?: number
}

export interface TraceTotals {
  inputTokens?: number
  outputTokens?: number
  totalTokens?: number
  modelCalls?: number
}

export interface TraceSink {
  create(agent: string, label: string, initialMessage: string): void
  append(kind: string, role: string, content: string, payload?: unknown, usage?: TraceUsage): void
  finish(status: TraceFinishStatus, endMessage?: string, totals?: TraceTotals): void
  flush(): Promise<void>
}

export function createHttpTraceSink(baseUrl: string): TraceSink {
  const base = baseUrl.replace(/\/+$/, '')
  let traceId: string | null = null
  let dead = false
  let warned = false
  let chain: Promise<void> = Promise.resolve()

  function warnOnce(message: string) {
    if (!warned) {
      warned = true
      console.warn(`[trace] ${message} (further trace errors suppressed)`)
    }
  }

  function step(fn: () => Promise<void>) {
    chain = chain.then(fn).catch((err: any) => warnOnce(err?.message || String(err)))
  }

  async function post(path: string, method: string, body: unknown): Promise<any> {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { 'content-type': 'application/json', 'x-planner-source': 'agent' },
      body: JSON.stringify(body),
    })
    if (!response.ok) {
      const detail = await response.json().catch(() => null) as any
      throw new Error(detail?.statusMessage || `trace API ${method} ${path} returned ${response.status}`)
    }
    return response.json().catch(() => null)
  }

  return {
    create(agent, label, initialMessage) {
      step(async () => {
        try {
          const body = await post('/api/traces', 'POST', { agent, label, initialMessage })
          traceId = typeof body?.id === 'string' ? body.id : null
          if (!traceId) {
            dead = true
            throw new Error('trace API did not return an id')
          }
        }
        catch (err) {
          dead = true
          throw err
        }
      })
    },
    append(kind, role, content, payload, usage) {
      step(async () => {
        if (dead || !traceId) return
        await post(`/api/traces/${traceId}/messages`, 'POST', {
          kind,
          role,
          content,
          ...(payload !== undefined ? { payload } : {}),
          ...(usage !== undefined ? { usage } : {}),
        })
      })
    },
    finish(status, endMessage, totals) {
      step(async () => {
        if (dead || !traceId) return
        await post(`/api/traces/${traceId}`, 'PATCH', {
          status,
          ...(endMessage !== undefined ? { endMessage } : {}),
          ...(totals !== undefined ? { totals } : {}),
        })
      })
    },
    flush: () => chain,
  }
}
