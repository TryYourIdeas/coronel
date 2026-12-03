import { AsyncLocalStorage } from 'node:async_hooks'
import type { H3Event } from 'h3'
import { connect, type MqttClient } from 'mqtt'

// Collections whose mutations are broadcast; structural entities and products
// are deliberately silent (the agent only reacts to planning work items).
const EVENT_COLLECTIONS = new Set(['epics', 'stories', 'tasks'])

const sourceStorage = new AsyncLocalStorage<{ source: string }>()

export function runWithSource<T>(source: string, fn: () => T): T {
  return sourceStorage.run({ source }, fn)
}

export function eventSource(): string {
  return sourceStorage.getStore()?.source ?? 'user'
}

// Writes arriving through the MCP proxy are agent-caused; tagging them lets
// the event consumer ignore its own mutations instead of looping on them.
export function requestSource(event: H3Event): string {
  return getHeader(event, 'x-planner-source') === 'agent' ? 'agent' : 'user'
}

let client: MqttClient | null = null
let warned = false

function warnOnce(message: string) {
  if (!warned) {
    warned = true
    console.warn(`[events] ${message} (further event errors suppressed)`)
  }
}

function getClient(): MqttClient | null {
  if (client) return client
  try {
    client = connect(process.env.MQTT_URL || 'mqtt://localhost:1883', {
      reconnectPeriod: 5000,
      connectTimeout: 5000,
      clientId: `planner-api-${process.pid}`,
    })
    client.on('error', err => warnOnce(`mqtt error: ${err.message}`))
    client.on('connect', () => {
      warned = false
      console.log('[events] mqtt connected')
    })
  }
  catch (err: any) {
    warnOnce(`mqtt init failed: ${err?.message || err}`)
    client = null
  }
  return client
}

// Connect at startup: a lazily-created client is still handshaking when the
// first write arrives, and that event would be dropped by the connected guard.
getClient()

export interface PlannerEvent {
  collection: string
  action: 'created' | 'updated'
  id: string
  at: string
  source: string
  entity: Record<string, any>
  changes?: Record<string, { from: any, to: any }>
}

export function publishEvent(
  collection: string,
  action: 'created' | 'updated',
  entity: Record<string, any>,
  changes?: Record<string, { from: any, to: any }>,
) {
  if (!EVENT_COLLECTIONS.has(collection)) return
  try {
    const mqtt = getClient()
    // Drop while disconnected rather than let mqtt.js buffer unboundedly;
    // missed events are acceptable (see architecture notes), a leaked planner
    // write is not.
    if (!mqtt?.connected) return
    const event: PlannerEvent = {
      collection,
      action,
      id: String(entity.id),
      at: new Date().toISOString(),
      source: eventSource(),
      entity,
      ...(changes && Object.keys(changes).length ? { changes } : {}),
    }
    mqtt.publish(`planner/events/${collection}/${action}`, JSON.stringify(event), { qos: 1 }, () => {})
  }
  catch (err: any) {
    // never fail a planner write because of eventing
    warnOnce(`publish failed: ${err?.message || err}`)
  }
}
