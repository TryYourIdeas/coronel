import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestDb } from './helpers/pglite'
import { importDatabase } from '../scripts/import-json.ts'
import * as schema from '../server/db/schema'

const FIXTURE = JSON.parse(readFileSync(
  fileURLToPath(new URL('./helpers/import-fixture.json', import.meta.url)),
  'utf8',
))

const EXPECTED_COUNTS = {
  products: 2,
  documents: 1,
  applications: 1,
  modules: 1,
  components: 1,
  epics: 2,
  stories: 2,
  tasks: 2,
  sprints: 2,
  comments: 3,
  projects: 1,
  questions: 1,
  results: 1,
  reports: 1,
  reportVersions: 1,
}

const STORY = '88888888-8888-4888-8888-888888888881'
const TASK = '77777777-7777-4777-8777-777777777771'
const DOCUMENT = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'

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

describe('importDatabase', () => {
  it('imports every collection and preserves relationships and timestamps', async () => {
    const result = await importDatabase({ db: testDb.db, data: FIXTURE })

    expect(result.dryRun).toBe(false)
    expect(result.counts).toMatchObject(EXPECTED_COUNTS)
    expect(result.storyDocuments).toBe(1)

    const links = await testDb.db.select().from(schema.storyDocuments)
    expect(links).toHaveLength(1)
    expect(links[0]).toMatchObject({ storyId: STORY, documentId: DOCUMENT, position: 0 })

    const comments = await testDb.db.select().from(schema.comments)
    expect(comments.find(comment => comment.id === '66666666-6666-4666-8666-666666666661')).toMatchObject({
      entityType: 'story',
      entityId: STORY,
      storyId: STORY,
      epicId: null,
      taskId: null,
    })
    expect(comments.find(comment => comment.id === '66666666-6666-4666-8666-666666666662')).toMatchObject({
      entityType: 'task',
      taskId: TASK,
    })

    const [story] = await testDb.db.select().from(schema.stories)
      .where(eq(schema.stories.id, STORY))
    expect(story.createdAt.toISOString()).toBe('2026-12-01T10:40:00.000Z')
    expect(story.updatedAt!.toISOString()).toBe('2026-12-02T10:40:00.000Z')
    expect(story.sprintId).toBe('99999999-9999-4999-8999-999999999991')

    const tasks = await testDb.db.select().from(schema.tasks)
    const legacy = tasks.find(task => task.id === '77777777-7777-4777-8777-777777777772')!
    expect(legacy.applicationId).toBeNull()

    const [report] = await testDb.db.select().from(schema.reports)
    expect(report.references).toEqual([
      { resultId: '33333333-3333-4333-8333-333333333331', questionId: '44444444-4444-4444-8444-444444444441', text: 'Result' },
    ])

    const sprints = await testDb.db.select().from(schema.sprints)
    expect(sprints.filter(sprint => sprint.active)).toHaveLength(1)
  })

  it('refuses a non-empty target without force and writes nothing', async () => {
    await importDatabase({ db: testDb.db, data: FIXTURE })

    await expect(importDatabase({ db: testDb.db, data: FIXTURE }))
      .rejects.toMatchObject({ code: 'TARGET_NOT_EMPTY' })

    expect(await testDb.db.select().from(schema.products)).toHaveLength(2)
    expect(await testDb.db.select().from(schema.storyDocuments)).toHaveLength(1)
  })

  it('force-truncates and reloads idempotently', async () => {
    await importDatabase({ db: testDb.db, data: FIXTURE, force: true })
    const result = await importDatabase({ db: testDb.db, data: FIXTURE, force: true })

    expect(result.counts).toMatchObject(EXPECTED_COUNTS)
    expect(await testDb.db.select().from(schema.stories)).toHaveLength(2)
    expect(await testDb.db.select().from(schema.storyDocuments)).toHaveLength(1)
  })

  it('dry run validates and reports counts without writing', async () => {
    const result = await importDatabase({ db: testDb.db, data: FIXTURE, dryRun: true })

    expect(result.dryRun).toBe(true)
    expect(result.counts).toMatchObject(EXPECTED_COUNTS)
    expect(await testDb.db.select().from(schema.products)).toHaveLength(0)
  })

  it('rejects orphan references before writing anything', async () => {
    const broken = structuredClone(FIXTURE)
    broken.stories[0].epicId = '00000000-0000-4000-8000-000000000000'

    await expect(importDatabase({ db: testDb.db, data: broken }))
      .rejects.toMatchObject({ code: 'INVALID_SOURCE' })

    expect(await testDb.db.select().from(schema.products)).toHaveLength(0)
    expect(await testDb.db.select().from(schema.stories)).toHaveLength(0)
  })

  it('rejects more than one active sprint', async () => {
    const broken = structuredClone(FIXTURE)
    broken.sprints[1].active = true

    await expect(importDatabase({ db: testDb.db, data: broken }))
      .rejects.toThrow(/more than one active sprint/i)
  })

  it('rejects duplicate report versions', async () => {
    const broken = structuredClone(FIXTURE)
    broken.reportVersions.push({
      ...broken.reportVersions[0],
      id: '11111111-1111-4111-8111-111111111113',
    })

    await expect(importDatabase({ db: testDb.db, data: broken }))
      .rejects.toThrow(/duplicate report version/i)
  })

  it('rejects comments whose target does not exist', async () => {
    const broken = structuredClone(FIXTURE)
    broken.comments[0].entityId = '00000000-0000-4000-8000-000000000000'

    await expect(importDatabase({ db: testDb.db, data: broken }))
      .rejects.toThrow(/comment target/i)
  })
})