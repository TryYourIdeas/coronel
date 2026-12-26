import { Pool } from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { describeError } from './describe-error.ts'

const url = process.env.DATABASE_URL
if (!url) {
  console.error('DATABASE_URL is required (set it in .env)')
  process.exit(1)
}

const pool = new Pool({ connectionString: url })
try {
  await migrate(drizzle(pool), { migrationsFolder: './drizzle' })
  console.log('Database migrations applied.')
}
catch (error: any) {
  console.error('Migration failed:', describeError(error))
  process.exitCode = 1
}
finally {
  await pool.end()
}