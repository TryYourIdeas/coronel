export const TRACE_KINDS = ['initial', 'agent', 'reasoning', 'tool_call', 'tool_result', 'end_turn', 'error'] as const
export type TraceKind = (typeof TRACE_KINDS)[number]

export const TRACE_STATUSES = ['running', 'finished', 'error'] as const
export type TraceStatus = (typeof TRACE_STATUSES)[number]

export interface MessageUsage {
  input_tokens?: number
  output_tokens?: number
  total_tokens?: number
}

export interface TraceRow {
  id: string
  agent: string
  label: string
  status: TraceStatus
  created_at: string
  finished_at: string | null
  total_input_tokens?: number | null
  total_output_tokens?: number | null
  total_tokens?: number | null
  model_calls?: number | null
  initial_message?: string | null
}

export interface TraceMessageRow {
  seq: number
  kind: TraceKind
  role: string
  content: string
  payload: unknown
  usage?: MessageUsage | null
  created_at: string
}
