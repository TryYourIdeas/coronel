import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = vi.hoisted(() => ({
  STATUSES: ['backlog', 'todo', 'in_progress', 'finished', 'done', 'cancelled'],
  createItem: vi.fn(),
  getItem: vi.fn(),
  updateItem: vi.fn(),
}))
vi.mock('../server/utils/store', () => store)

import type { AiActions, AiContext } from '../server/utils/ai'

const { buildTools, executeTool } = await import('../server/utils/ai')

const productCtx: AiContext = {
  kind: 'product',
  entity: { id: 'p1', name: 'Coronel Planner' },
  children: [{ id: 'e1', title: 'Existing epic' }],
  forms: { epic: { title: '', description: '' } },
}

function actions(): AiActions {
  return { formUpdates: [], dataChanges: [] }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('buildTools', () => {
  it('offers create_epic alongside the existing tools on a product context', () => {
    const names = buildTools(productCtx).map(t => t.name)
    expect(names).toContain('create_epic')
    expect(names).toContain('create_story')
    expect(names).toContain('create_task')
    expect(names).toContain('update_entity')
    expect(names).toContain('fill_form')
  })

  it('create_epic defaults to the product on screen and requires a title', () => {
    const tool = buildTools(productCtx).find(t => t.name === 'create_epic')!
    const schema = tool.input_schema as any
    expect(schema.required).toEqual(['title'])
    expect(schema.properties.product_id).toBeTruthy()
    expect(tool.description).toContain('defaults to the product on screen')
  })
})

describe('executeTool create_epic', () => {
  it('creates an epic under the product on screen by default', async () => {
    store.getItem.mockImplementation((c: string, id: string) => (c === 'products' && id === 'p1' ? { id: 'p1' } : undefined))
    store.createItem.mockReturnValue({ id: 'e2', title: 'New epic', productId: 'p1', status: 'backlog' })
    const acts = actions()

    const result = JSON.parse(await executeTool('create_epic', { title: 'New epic', description: 'desc' }, productCtx, acts))

    expect(result.ok).toBe(true)
    expect(store.createItem).toHaveBeenCalledWith('epics', { productId: 'p1', title: 'New epic', description: 'desc' })
    expect(acts.dataChanges).toEqual(['Created epic "New epic"'])
  })

  it('accepts an explicit product_id', async () => {
    store.getItem.mockReturnValue({ id: 'p9' })
    store.createItem.mockReturnValue({ id: 'e3', title: 'T' })

    await executeTool('create_epic', { product_id: 'p9', title: 'T' }, productCtx, actions())

    expect(store.createItem).toHaveBeenCalledWith('epics', { productId: 'p9', title: 'T', description: '' })
  })

  it('rejects a missing or unknown product without creating anything', async () => {
    store.getItem.mockReturnValue(undefined)
    const noProductCtx: AiContext = { kind: 'epic', entity: { id: 'e1' }, children: [], forms: {} }

    const missing = JSON.parse(await executeTool('create_epic', { title: 'T' }, noProductCtx, actions()))
    expect(missing.error).toContain('product_id is required')

    const unknown = JSON.parse(await executeTool('create_epic', { product_id: 'ghost', title: 'T' }, productCtx, actions()))
    expect(unknown.error).toContain('must reference an existing product')
    expect(store.createItem).not.toHaveBeenCalled()
  })

  it('rejects an empty title', async () => {
    const result = JSON.parse(await executeTool('create_epic', { title: '  ' }, productCtx, actions()))
    expect(result.error).toContain('title is required')
    expect(store.createItem).not.toHaveBeenCalled()
  })
})
