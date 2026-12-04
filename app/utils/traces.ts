const KIND_META: Record<string, { label: string, className: string }> = {
  initial: { label: 'Initial message', className: 'msg-initial' },
  agent: { label: 'Agent', className: 'msg-agent' },
  reasoning: { label: 'Reasoning', className: 'msg-reasoning' },
  tool_call: { label: 'Tool call', className: 'msg-tool-call' },
  tool_result: { label: 'Tool result', className: 'msg-tool-result' },
  end_turn: { label: 'End turn', className: 'msg-end-turn' },
  error: { label: 'Error', className: 'msg-error' },
}

export function kindMeta(kind: string): { label: string, className: string } {
  return KIND_META[kind] ?? { label: kind, className: 'msg-other' }
}

export function truncate(text: string, max = 120): string {
  if (!text) return ''
  const flat = String(text).replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, Math.max(1, max - 3))}…` : flat
}

export function formatTimestamp(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const utc = date.toISOString()
  return `${utc.slice(0, 10)} ${utc.slice(11, 16)} UTC`
}

export function formatPayload(payload: unknown): string {
  if (payload === null || payload === undefined) return ''
  if (typeof payload === 'string') return payload
  try {
    return JSON.stringify(payload, null, 2)
  }
  catch {
    const seen = new WeakSet()
    return JSON.stringify(payload, (_key, value) => {
      if (typeof value === 'object' && value !== null) {
        if (seen.has(value)) return '[circular]'
        seen.add(value)
      }
      return value
    }, 2)
  }
}

export function formatTokens(count?: number | null): string {
  if (count === null || count === undefined) return '—'
  return Number(count).toLocaleString('en-US')
}

export interface TraceUsageSummary {
  total_input_tokens?: number | null
  total_output_tokens?: number | null
  total_tokens?: number | null
  model_calls?: number | null
}

export function formatUsage(trace?: TraceUsageSummary | null): string {
  if (!trace || trace.total_tokens === null || trace.total_tokens === undefined) return 'usage unavailable'
  const parts = [
    `${formatTokens(trace.total_input_tokens)} in`,
    `${formatTokens(trace.total_output_tokens)} out`,
    `${formatTokens(trace.total_tokens)} total`,
  ]
  if (trace.model_calls !== null && trace.model_calls !== undefined) {
    parts.push(`${trace.model_calls} model calls`)
  }
  return parts.join(' · ')
}
