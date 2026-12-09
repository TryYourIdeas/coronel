import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { createTestDb, IDS } from './helpers/pglite'
import * as schema from '../server/db/schema'

let testDb: Awaited<ReturnType<typeof createTestDb>>

beforeAll(async () => {
  testDb = await createTestDb()
})

afterAll(async () => {
  await testDb.close()
})

beforeEach(async () => {
  await testDb.reset()
})

async function codeOf(run: Promise<unknown>): Promise<string | undefined> {
  try {
    await run
    return undefined
  }
  catch (err: any) {
    return err?.code ?? err?.cause?.code
  }
}

async function seedParents() {
  await testDb.db.insert(schema.products).values([
    { id: IDS.product, name: 'Product' },
    { id: IDS.product2, name: 'Product 2' },
  ])
  await testDb.db.insert(schema.applications).values({ id: IDS.application, productId: IDS.product, name: 'App' })
  await testDb.db.insert(schema.modules).values({ id: IDS.module, applicationId: IDS.application, name: 'Module' })
  await testDb.db.insert(schema.components).values({ id: IDS.component, moduleId: IDS.module, name: 'Component' })
  await testDb.db.insert(schema.epics).values({ id: IDS.epic, productId: IDS.product, title: 'Epic' })
  await testDb.db.insert(schema.sprints).values({
    id: IDS.sprint,
    goal: 'Sprint',
    startDate: '2026-12-01',
    duration: 'one_week',
    endDate: '2026-12-07',
  })
}

describe('schema', () => {
  it('creates every planner table', async () => {
    const result = await testDb.pg.query<{ table_name: string }>(
      `select table_name from information_schema.tables where table_schema = 'public' order by table_name`,
    )
    const names = result.rows.map(row => row.table_name)
    for (const table of [
      'products', 'documents', 'applications', 'modules', 'components', 'epics',
      'sprints', 'stories', 'story_documents', 'tasks', 'comments', 'projects',
      'questions', 'results', 'reports', 'report_versions',
    ]) {
      expect(names).toContain(table)
    }
  })

  it('allows only one active sprint', async () => {
    await seedParents()
    expect(await codeOf(testDb.db.insert(schema.sprints).values({
      id: IDS.sprint2,
      goal: 'Second',
      startDate: '2026-12-08',
      duration: 'one_week',
      endDate: '2026-12-14',
      active: true,
    }))).toBeUndefined()

    expect(await codeOf(testDb.db.insert(schema.sprints).values({
      goal: 'Third',
      startDate: '2026-12-15',
      duration: 'one_week',
      endDate: '2026-12-21',
      active: true,
    }))).toBe('23505')
  })

  it('rejects duplicate report versions', async () => {
    await testDb.db.insert(schema.projects).values({ id: IDS.project, name: 'Project' })
    await testDb.db.insert(schema.reports).values({ id: IDS.report, projectId: IDS.project, title: 'Report' })
    await testDb.db.insert(schema.reportVersions).values({ reportId: IDS.report, version: 1, title: 'Report' })
    expect(await codeOf(testDb.db.insert(schema.reportVersions).values({
      reportId: IDS.report,
      version: 1,
      title: 'Duplicate',
    }))).toBe('23505')
  })

  it('requires comments to target exactly one entity', async () => {
    await seedParents()
    await testDb.db.insert(schema.stories).values({ id: IDS.story, epicId: IDS.epic, title: 'Story' })

    expect(await codeOf(testDb.db.insert(schema.comments).values({
      entityType: 'story',
      entityId: IDS.story,
      author: 'user',
      text: 'No story foreign key',
    }))).toBe('23514')

    expect(await codeOf(testDb.db.insert(schema.comments).values({
      entityType: 'story',
      entityId: IDS.story,
      epicId: IDS.epic,
      storyId: IDS.story,
      author: 'user',
      text: 'Two targets',
    }))).toBe('23514')
  })

  it('rejects orphans and invalid dates', async () => {
    expect(await codeOf(testDb.db.insert(schema.epics).values({
      productId: IDS.product,
      title: 'Orphan epic',
    }))).toBe('23503')

    expect(await codeOf(testDb.db.insert(schema.sprints).values({
      goal: 'Backwards',
      startDate: '2026-12-07',
      duration: 'one_week',
      endDate: '2026-12-01',
    }))).toBe('23514')
  })

  it('cascades product deletion through the planning graph', async () => {
    await seedParents()
    await testDb.db.insert(schema.stories).values({ id: IDS.story, epicId: IDS.epic, title: 'Story' })
    await testDb.db.insert(schema.tasks).values({ id: IDS.task, storyId: IDS.story, title: 'Task' })
    await testDb.db.insert(schema.comments).values({
      entityType: 'story',
      entityId: IDS.story,
      storyId: IDS.story,
      author: 'user',
      text: 'Comment',
    })

    await testDb.db.delete(schema.products).where(eq(schema.products.id, IDS.product))

    expect(await testDb.db.select().from(schema.applications)).toHaveLength(0)
    expect(await testDb.db.select().from(schema.modules)).toHaveLength(0)
    expect(await testDb.db.select().from(schema.components)).toHaveLength(0)
    expect(await testDb.db.select().from(schema.epics)).toHaveLength(0)
    expect(await testDb.db.select().from(schema.stories)).toHaveLength(0)
    expect(await testDb.db.select().from(schema.tasks)).toHaveLength(0)
    expect(await testDb.db.select().from(schema.comments)).toHaveLength(0)
  })

  it('nulls a story sprint when the sprint is deleted', async () => {
    await seedParents()
    await testDb.db.insert(schema.stories).values({
      id: IDS.story,
      epicId: IDS.epic,
      sprintId: IDS.sprint,
      title: 'Story',
    })

    await testDb.db.delete(schema.sprints).where(eq(schema.sprints.id, IDS.sprint))

    const [story] = await testDb.db.select().from(schema.stories).where(eq(schema.stories.id, IDS.story))
    expect(story.sprintId).toBeNull()
  })

  it('removes story documents when the document is deleted', async () => {
    await seedParents()
    await testDb.db.insert(schema.documents).values({ id: IDS.document, productId: IDS.product, name: 'Doc' })
    await testDb.db.insert(schema.stories).values({ id: IDS.story, epicId: IDS.epic, title: 'Story' })
    await testDb.db.insert(schema.storyDocuments).values({ storyId: IDS.story, documentId: IDS.document })

    await testDb.db.delete(schema.documents).where(eq(schema.documents.id, IDS.document))

    expect(await testDb.db.select().from(schema.storyDocuments)).toHaveLength(0)
    expect(await testDb.db.select().from(schema.stories)).toHaveLength(1)
  })
})