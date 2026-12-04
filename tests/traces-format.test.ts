import { describe, expect, it } from 'vitest'
import { formatPayload, formatTimestamp, formatTokens, formatUsage, kindMeta, truncate } from '../app/utils/traces'

describe('truncate', () => {
  it('shortens long text with an ellipsis', () => {
    expect(truncate('abcdefghij', 6)).toBe('abc…')
  })

  it('leaves short text untouched and collapses newlines for list previews', () => {
    expect(truncate('short', 6)).toBe('short')
    expect(truncate('multi\n  line\r\ntext', 100)).toBe('multi line text')
  })

  it('handles empty and missing input', () => {
    expect(truncate('', 10)).toBe('')
    expect(truncate(undefined as any, 10)).toBe('')
  })
})

describe('formatTimestamp', () => {
  it('renders a deterministic UTC date-time', () => {
    expect(formatTimestamp('2026-12-03T21:05:09.123Z')).toBe('2026-12-03 21:05 UTC')
  })

  it('returns the raw value when unparsable', () => {
    expect(formatTimestamp('not-a-date')).toBe('not-a-date')
  })
})

describe('kindMeta', () => {
  it('maps every known kind to a label and css class', () => {
    expect(kindMeta('initial')).toEqual({ label: 'Initial message', className: 'msg-initial' })
    expect(kindMeta('agent')).toEqual({ label: 'Agent', className: 'msg-agent' })
    expect(kindMeta('tool_call')).toEqual({ label: 'Tool call', className: 'msg-tool-call' })
    expect(kindMeta('tool_result')).toEqual({ label: 'Tool result', className: 'msg-tool-result' })
    expect(kindMeta('end_turn')).toEqual({ label: 'End turn', className: 'msg-end-turn' })
    expect(kindMeta('error')).toEqual({ label: 'Error', className: 'msg-error' })
    expect(kindMeta('reasoning')).toEqual({ label: 'Reasoning', className: 'msg-reasoning' })
  })

  it('falls back gracefully for unknown kinds', () => {
    expect(kindMeta('weird')).toEqual({ label: 'weird', className: 'msg-other' })
  })
})

describe('formatPayload', () => {
  it('pretty-prints objects as JSON', () => {
    expect(formatPayload({ a: 1 })).toBe('{\n  "a": 1\n}')
  })

  it('passes strings through and empties null/undefined', () => {
    expect(formatPayload('raw text')).toBe('raw text')
    expect(formatPayload(null)).toBe('')
    expect(formatPayload(undefined)).toBe('')
  })

  it('stringifies circular payloads without throwing', () => {
    const circular: any = { name: 'loop' }
    circular.self = circular
    expect(formatPayload(circular)).toContain('loop')
  })
})

describe('formatTokens', () => {
  it('formats counts with thousands separators', () => {
    expect(formatTokens(1234567)).toBe('1,234,567')
    expect(formatTokens(0)).toBe('0')
  })

  it('renders missing usage as an em dash for legacy traces', () => {
    expect(formatTokens(null)).toBe('—')
    expect(formatTokens(undefined)).toBe('—')
  })
})

describe('formatUsage', () => {
  it('summarizes aggregated trace totals', () => {
    expect(formatUsage({ total_input_tokens: 100, total_output_tokens: 50, total_tokens: 150, model_calls: 3 }))
      .toBe('100 in · 50 out · 150 total · 3 model calls')
  })

  it('reports unavailable for traces without token data', () => {
    expect(formatUsage({ total_input_tokens: null, total_output_tokens: null, total_tokens: null, model_calls: null }))
      .toBe('usage unavailable')
    expect(formatUsage(null)).toBe('usage unavailable')
  })
})
