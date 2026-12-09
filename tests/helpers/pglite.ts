import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import { fileURLToPath } from 'node:url'
import { setDb, type StoreDb } from '../../server/db/client'
import * as schema from '../../server/db/schema'

const MIGRATIONS = fileURLToPath(new URL('../../drizzle', import.meta.url))

export const IDS = {
  product: '11111111-1111-4111-8111-111111111111',
  product2: '11111111-1111-4111-8111-222222222222',
  document: '11111111-1111-4111-8111-333333333333',
  application: '11111111-1111-4111-8111-444444444444',
  application2: '11111111-1111-4111-8111-555555555555',
  module: '11111111-1111-4111-8111-666666666666',
  component: '11111111-1111-4111-8111-777777777777',
  epic: '11111111-1111-4111-8111-888888888888',
  epic2: '11111111-1111-4111-8111-999999999999',
  sprint: '22222222-2222-4222-8222-111111111111',
  sprint2: '22222222-2222-4222-8222-222222222222',
  story: '33333333-3333-4333-8333-111111111111',
  task: '44444444-4444-4444-8444-111111111111',
  project: '55555555-5555-4555-8555-111111111111',
  question: '66666666-6666-4666-8666-111111111111',
  result: '77777777-7777-4777-8777-111111111111',
  report: '88888888-8888-4888-8888-111111111111',
} as const

export async function createTestDb() {
  const pg = new PGlite()
  const db = drizzle(pg, { schema })
  await migrate(db, { migrationsFolder: MIGRATIONS })
  setDb(db as unknown as StoreDb)
  return {
    pg,
    db,
    reset: async () => {
      await pg.exec(`
        TRUNCATE
          products, documents, applications, modules, components, epics, sprints,
          stories, story_documents, tasks, comments, projects, questions, results,
          reports, report_versions
        RESTART IDENTITY CASCADE
      `)
    },
    close: async () => {
      setDb(null)
      await pg.close()
    },
  }
}

export type TestDb = Awaited<ReturnType<typeof createTestDb>>['db']