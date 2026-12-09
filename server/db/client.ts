import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import * as schema from './schema'

export type StoreDb = NodePgDatabase<typeof schema>

let pool: Pool | null = null
let instance: StoreDb | null = null
let override: StoreDb | null = null

// Tests inject a PGlite-backed database; production always comes from DATABASE_URL.
export function setDb(next: StoreDb | null) {
  override = next
}

export function getDb(): StoreDb {
  if (override) return override
  if (!process.env.DATABASE_URL) {
    throw createError({
      statusCode: 503,
      statusMessage: 'DATABASE_URL is not configured',
    })
  }
  pool ??= new Pool({ connectionString: process.env.DATABASE_URL, max: 10 })
  instance ??= drizzle(pool, { schema })
  return instance
}

export async function closeDb(): Promise<void> {
  await pool?.end()
  pool = null
  instance = null
}