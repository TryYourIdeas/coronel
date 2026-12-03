import { beforeEach, describe, expect, it, vi } from 'vitest'

const client = vi.hoisted(() => ({
  connected: true,
  publish: vi.fn(),
  on: vi.fn(),
}))
vi.mock('mqtt', () => ({ connect: () => client }))

let events: typeof import('../server/utils/events')

beforeEach(async () => {
  vi.clearAllMocks()
  client.connected = true
  process.env.MQTT_URL = 'mqtt://test:1883'
  vi.resetModules()
  events = await import('../server/utils/events')
})

function lastPayload() {
  const call = client.publish.mock.calls.at(-1)
  return { topic: call[0] as string, payload: JSON.parse(call[1] as string), opts: call[2] }
}

describe('publishEvent', () => {
  it('publishes work-item events to the planner topic with qos 1', () => {
    events.publishEvent('tasks', 'created', { id: 't1', title: 'x' })

    expect(client.publish).toHaveBeenCalledTimes(1)
    const { topic, payload, opts } = lastPayload()
    expect(topic).toBe('planner/events/tasks/created')
    expect(payload).toMatchObject({
      collection: 'tasks',
      action: 'created',
      id: 't1',
      source: 'user',
      entity: { id: 't1', title: 'x' },
    })
    expect(payload.at).toBeTruthy()
    expect(opts).toEqual({ qos: 1 })
  })

  it('stays silent for collections outside the event set', () => {
    events.publishEvent('products', 'created', { id: 'p1' })
    events.publishEvent('applications', 'updated', { id: 'a1' })
    events.publishEvent('documents', 'created', { id: 'd1' })
    expect(client.publish).not.toHaveBeenCalled()
  })

  it('drops events while the broker is disconnected instead of buffering', () => {
    client.connected = false
    events.publishEvent('stories', 'created', { id: 's1' })
    expect(client.publish).not.toHaveBeenCalled()
  })

  it('tags the source from the surrounding runWithSource scope', () => {
    events.runWithSource('agent', () => events.publishEvent('stories', 'updated', { id: 's1' }))
    expect(lastPayload().payload.source).toBe('agent')

    events.publishEvent('stories', 'updated', { id: 's1' })
    expect(lastPayload().payload.source).toBe('user')
  })

  it('includes the changes diff only when non-empty', () => {
    events.publishEvent('epics', 'updated', { id: 'e1' }, { status: { from: 'todo', to: 'done' } })
    expect(lastPayload().payload.changes).toEqual({ status: { from: 'todo', to: 'done' } })

    events.publishEvent('epics', 'updated', { id: 'e1' }, {})
    expect(lastPayload().payload.changes).toBeUndefined()
  })
})
