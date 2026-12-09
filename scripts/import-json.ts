import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { getTableColumns, getTableName, sql } from 'drizzle-orm'
import { Pool } from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import * as schema from '../server/db/schema.ts'
import { isUuid } from '../shared/ids.ts'
import { SPRINT_DURATIONS, isValidSprintDate } from '../shared/sprints.ts'
import { validateDescription, validateRepositoryUrl } from '../shared/validation.ts'

const COLLECTIONS = [
  'products',
  'documents',
  'applications',
  'modules',
  'components',
  'epics',
  'stories',
  'tasks',
  'sprints',
  'comments',
  'projects',
  'questions',
  'results',
  'reports',
  'reportVersions',
] as const

type Collection = (typeof COLLECTIONS)[number]

const INSERT_ORDER: Collection[] = [
  'products',
  'documents',
  'applications',
  'modules',
  'components',
  'epics',
  'sprints',
  'stories',
  'tasks',
  'comments',
  'projects',
  'questions',
  'results',
  'reports',
  'reportVersions',
]

const TABLES: Record<Collection, any> = {
  products: schema.products,
  documents: schema.documents,
  applications: schema.applications,
  modules: schema.modules,
  components: schema.components,
  epics: schema.epics,
  stories: schema.stories,
  tasks: schema.tasks,
  sprints: schema.sprints,
  comments: schema.comments,
  projects: schema.projects,
  questions: schema.questions,
  results: schema.results,
  reports: schema.reports,
  reportVersions: schema.reportVersions,
}

const COLUMNS = Object.fromEntries(
  COLLECTIONS.map(collection => [
    collection,
    Object.keys(getTableColumns(TABLES[collection])),
  ]),
) as Record<Collection, string[]>

const TABLE_NAMES = COLLECTIONS.map(collection => getTableName(TABLES[collection]))

const REQUIRED: Record<Collection, string[]> = {
  products: ['name'],
  documents: ['productId', 'name'],
  applications: ['productId', 'name'],
  modules: ['applicationId', 'name'],
  components: ['moduleId', 'name'],
  epics: ['productId', 'title'],
  stories: ['epicId', 'title'],
  tasks: ['storyId', 'title'],
  sprints: ['goal', 'startDate', 'duration'],
  comments: ['entityType', 'entityId', 'author', 'text'],
  projects: ['name'],
  questions: ['projectId', 'title'],
  results: ['projectId', 'questionId', 'text'],
  reports: ['projectId', 'title'],
  reportVersions: ['reportId', 'title'],
}

const STATUSES = ['backlog', 'todo', 'in_progress', 'finished', 'done', 'cancelled']
const DOCUMENT_TYPES = ['specification', 'design', 'plan', 'other']
const COMMENT_TYPES = ['epic', 'story', 'task'] as const

const COMMENT_COLLECTIONS = {
  epic: 'epics',
  story: 'stories',
  task: 'tasks',
} as const satisfies Record<string, Collection>

export class ImportError extends Error {
  code: string

  constructor(message: string, code = 'INVALID_SOURCE') {
    super(message)
    this.name = 'ImportError'
    this.code = code
  }
}

function fail(message: string, code = 'INVALID_SOURCE'): never {
  throw new ImportError(message, code)
}

function isRecord(value: unknown): value is Record<string, any> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function parseTimestamp(value: unknown, where: string): Date | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string') fail(`${where}: expected an ISO timestamp`)
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) fail(`${where}: invalid timestamp "${value}"`)
  return date
}

function requireString(row: Record<string, any>, field: string, where: string) {
  if (typeof row[field] !== 'string' || !row[field].trim()) {
    fail(`${where}: "${field}" is required`)
  }
}

function checkEnum(value: unknown, allowed: readonly string[], field: string, where: string) {
  if (value !== undefined && !allowed.includes(value as string)) {
    fail(`${where}: invalid ${field} "${value}"`)
  }
}

export interface NormalizedSource {
  rows: Record<Collection, Record<string, any>[]>
  storyDocuments: { storyId: string, documentId: string, position: number }[]
}

export function validateSource(data: unknown): NormalizedSource {
  if (!isRecord(data)) fail('Source must be a JSON object')

  const raw = {} as Record<Collection, Record<string, any>[]>
  for (const collection of COLLECTIONS) {
    if (!Array.isArray(data[collection])) {
      fail(`Collection "${collection}" is missing or not an array`)
    }
    raw[collection] = data[collection]
  }

  const ids = {} as Record<Collection, Set<string>>
  for (const collection of COLLECTIONS) {
    ids[collection] = new Set()
    raw[collection].forEach((row, index) => {
      const where = `${collection}[${index}]`
      if (!isRecord(row)) fail(`${where}: expected an object`)
      if (!isUuid(row.id)) fail(`${where}: id must be a UUID`)
      if (ids[collection].has(row.id)) fail(`${where}: duplicate id "${row.id}"`)
      ids[collection].add(row.id)

      for (const field of REQUIRED[collection]) requireString(row, field, where)
      checkEnum(row.status, STATUSES, 'status', where)
      const descriptionProblem = validateDescription(row.description)
      if (descriptionProblem) fail(`${where}: ${descriptionProblem}`)
    })
  }

  const requireParent = (
    value: unknown,
    collection: Collection,
    field: string,
    where: string,
  ) => {
    if (value === undefined || value === null) return
    if (!isUuid(value) || !ids[collection].has(value)) {
      fail(`${where}: "${field}" references missing ${collection} row "${value}"`)
    }
  }

  let activeSprints = 0
  for (const sprint of raw.sprints) {
    if (sprint.active === true) activeSprints += 1
  }
  if (activeSprints > 1) fail('Source has more than one active sprint')

  const reportById = new Map<string, Record<string, any>>()
  for (const report of raw.reports) reportById.set(report.id, report)

  const checkReferences = (references: unknown, projectId: string, where: string) => {
    if (!Array.isArray(references)) fail(`${where}: references must be an array`)
    for (const reference of references) {
      if (
        !isRecord(reference)
        || typeof reference.resultId !== 'string'
        || typeof reference.questionId !== 'string'
        || typeof reference.text !== 'string'
      ) {
        fail(`${where}: each reference needs resultId, questionId and text`)
      }
      if (!ids.results.has(reference.resultId)) fail(`${where}: reference result "${reference.resultId}" not found`)
      if (!ids.questions.has(reference.questionId)) fail(`${where}: reference question "${reference.questionId}" not found`)
      const result = raw.results.find(candidate => candidate.id === reference.resultId)!
      if (result.projectId !== projectId) fail(`${where}: reference result belongs to another project`)
      if (result.questionId !== reference.questionId) fail(`${where}: reference question does not match its result`)
    }
  }

  const normalized = {} as Record<Collection, Record<string, any>[]>
  const storyDocuments: NormalizedSource['storyDocuments'] = []
  const reportVersionKeys = new Set<string>()

  for (const collection of COLLECTIONS) {
    normalized[collection] = raw[collection].map((row, index) => {
      const where = `${collection}[${index}]`
      const out: Record<string, any> = {}
      for (const key of COLUMNS[collection]) {
        if (row[key] !== undefined) out[key] = row[key]
      }
      if (row.createdAt !== undefined) out.createdAt = parseTimestamp(row.createdAt, `${where}.createdAt`)
      if ('updatedAt' in out) {
        out.updatedAt = row.updatedAt == null ? null : parseTimestamp(row.updatedAt, `${where}.updatedAt`)
      }

      switch (collection) {
        case 'documents':
          checkEnum(row.type, DOCUMENT_TYPES, 'type', where)
          break
        case 'applications': {
          const repositoryProblem = validateRepositoryUrl(row.repositoryUrl)
          if (repositoryProblem) fail(`${where}: ${repositoryProblem}`)
          requireParent(row.productId, 'products', 'productId', where)
          break
        }
        case 'modules':
          requireParent(row.applicationId, 'applications', 'applicationId', where)
          break
        case 'components':
          requireParent(row.moduleId, 'modules', 'moduleId', where)
          break
        case 'epics':
          requireParent(row.productId, 'products', 'productId', where)
          break
        case 'sprints': {
          checkEnum(row.duration, SPRINT_DURATIONS, 'duration', where)
          if (typeof row.startDate !== 'string' || !isValidSprintDate(row.startDate)) {
            fail(`${where}: startDate must be YYYY-MM-DD`)
          }
          if (row.endDate !== undefined && (typeof row.endDate !== 'string' || !isValidSprintDate(row.endDate))) {
            fail(`${where}: endDate must be YYYY-MM-DD`)
          }
          if (row.endDate === undefined) fail(`${where}: "endDate" is required`)
          if (row.active !== undefined && typeof row.active !== 'boolean') fail(`${where}: active must be a boolean`)
          if (out.active === undefined) out.active = false
          break
        }
        case 'stories': {
          requireParent(row.epicId, 'epics', 'epicId', where)
          requireParent(row.applicationId, 'applications', 'applicationId', where)
          requireParent(row.moduleId, 'modules', 'moduleId', where)
          requireParent(row.componentId, 'components', 'componentId', where)
          requireParent(row.sprintId, 'sprints', 'sprintId', where)
          if (row.documentIds !== undefined && !Array.isArray(row.documentIds)) {
            fail(`${where}: documentIds must be an array`)
          }
          for (const [position, documentId] of (row.documentIds ?? []).entries()) {
            if (!ids.documents.has(documentId)) fail(`${where}: document "${documentId}" not found`)
            storyDocuments.push({ storyId: row.id, documentId, position })
          }
          break
        }
        case 'tasks':
          requireParent(row.storyId, 'stories', 'storyId', where)
          requireParent(row.applicationId, 'applications', 'applicationId', where)
          requireParent(row.moduleId, 'modules', 'moduleId', where)
          requireParent(row.componentId, 'components', 'componentId', where)
          break
        case 'comments': {
          checkEnum(row.entityType, COMMENT_TYPES, 'entityType', where)
          const target = COMMENT_COLLECTIONS[row.entityType as keyof typeof COMMENT_COLLECTIONS]
          if (!target || !ids[target].has(row.entityId)) {
            fail(`${where}: comment target ${row.entityType} "${row.entityId}" not found`)
          }
          out.epicId = row.entityType === 'epic' ? row.entityId : null
          out.storyId = row.entityType === 'story' ? row.entityId : null
          out.taskId = row.entityType === 'task' ? row.entityId : null
          break
        }
        case 'questions':
          requireParent(row.projectId, 'projects', 'projectId', where)
          break
        case 'results': {
          requireParent(row.projectId, 'projects', 'projectId', where)
          requireParent(row.questionId, 'questions', 'questionId', where)
          const question = raw.questions.find(candidate => candidate.id === row.questionId)!
          if (question.projectId !== row.projectId) fail(`${where}: result project must match its question`)
          const references = row.references ?? []
          if (!Array.isArray(references) || !references.every(reference => typeof reference === 'string')) {
            fail(`${where}: references must be an array of strings`)
          }
          out.references = references
          break
        }
        case 'reports': {
          requireParent(row.projectId, 'projects', 'projectId', where)
          if (row.version !== undefined && (!Number.isInteger(row.version) || row.version < 1)) {
            fail(`${where}: version must be a positive integer`)
          }
          if (out.content === undefined) out.content = ''
          if (out.version === undefined) out.version = 1
          checkReferences(row.references ?? [], row.projectId, where)
          out.references = row.references ?? []
          break
        }
        case 'reportVersions': {
          requireParent(row.reportId, 'reports', 'reportId', where)
          if (!Number.isInteger(row.version) || row.version < 1) fail(`${where}: version must be a positive integer`)
          const key = `${row.reportId}:${row.version}`
          if (reportVersionKeys.has(key)) fail(`${where}: duplicate report version ${row.version}`)
          reportVersionKeys.add(key)
          const report = reportById.get(row.reportId)
          if (!report) fail(`${where}: report "${row.reportId}" not found`)
          if (out.content === undefined) out.content = ''
          checkReferences(row.references ?? [], report.projectId, where)
          out.references = row.references ?? []
          break
        }
        default:
          break
      }

      return out
    })
  }

  return { rows: normalized, storyDocuments }
}

async function targetCounts(exec: any): Promise<Record<Collection, number>> {
  const counts = {} as Record<Collection, number>
  for (const collection of COLLECTIONS) {
    const [row] = await exec.select({ count: sql<number>`count(*)::int` }).from(TABLES[collection])
    counts[collection] = Number(row.count)
  }
  return counts
}

function formatCounts(counts: Record<Collection, number>): string {
  return COLLECTIONS
    .filter(collection => counts[collection] > 0)
    .map(collection => `${collection}=${counts[collection]}`)
    .join(', ')
}

export interface ImportOptions {
  db: any
  data: unknown
  force?: boolean
  dryRun?: boolean
}

export interface ImportResult {
  counts: Record<Collection, number>
  storyDocuments: number
  dryRun: boolean
}

export async function importDatabase({
  db,
  data,
  force = false,
  dryRun = false,
}: ImportOptions): Promise<ImportResult> {
  const { rows, storyDocuments } = validateSource(data)
  const sourceCounts = Object.fromEntries(
    COLLECTIONS.map(collection => [collection, rows[collection].length]),
  ) as Record<Collection, number>

  const existing = await targetCounts(db)
  if (Object.values(existing).some(count => count > 0) && !force) {
    throw new ImportError(
      `Target database already contains planner data (${formatCounts(existing)}); re-run with --force to replace it`,
      'TARGET_NOT_EMPTY',
    )
  }

  if (dryRun) {
    return { counts: sourceCounts, storyDocuments: storyDocuments.length, dryRun: true }
  }

  await db.transaction(async (tx: any) => {
    if (force) {
      const tables = TABLE_NAMES.map(name => `"${name}"`).join(', ')
      await tx.execute(sql.raw(`TRUNCATE ${tables} RESTART IDENTITY CASCADE`))
    }

    for (const collection of INSERT_ORDER) {
      if (rows[collection].length) {
        await tx.insert(TABLES[collection]).values(rows[collection])
      }
    }
    if (storyDocuments.length) {
      await tx.insert(schema.storyDocuments).values(storyDocuments)
    }

    const after = await targetCounts(tx)
    for (const collection of COLLECTIONS) {
      if (after[collection] !== rows[collection].length) {
        throw new ImportError(
          `Imported ${after[collection]} ${collection} rows but expected ${rows[collection].length}`,
          'COUNT_MISMATCH',
        )
      }
    }
    const [links] = await tx.select({ count: sql<number>`count(*)::int` }).from(schema.storyDocuments)
    if (Number(links.count) !== storyDocuments.length) {
      throw new ImportError(
        `Imported ${links.count} story document links but expected ${storyDocuments.length}`,
        'COUNT_MISMATCH',
      )
    }
  })

  return { counts: sourceCounts, storyDocuments: storyDocuments.length, dryRun: false }
}

function usage() {
  console.log(`Usage: npm run db:import -- [--file data/db.json] [--force] [--dry-run]

  --file <path>  JSON source file (default: data/db.json)
  --force        truncate planner tables before importing
  --dry-run      validate the source and report counts without writing`)
}

function parseArgs(argv: string[]) {
  let file = 'data/db.json'
  let force = false
  let dryRun = false

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--file') {
      file = argv[++index] ?? ''
      if (!file) fail('--file requires a path')
    }
    else if (arg === '--force') {
      force = true
    }
    else if (arg === '--dry-run') {
      dryRun = true
    }
    else if (arg === '--help' || arg === '-h') {
      usage()
      process.exit(0)
    }
    else {
      fail(`Unknown argument: ${arg}`)
    }
  }
  return { file, force, dryRun }
}

async function main() {
  const { file, force, dryRun } = parseArgs(process.argv.slice(2))
  const url = process.env.DATABASE_URL
  if (!url) fail('DATABASE_URL is required (set it in .env)', 'NO_DATABASE_URL')

  const data = JSON.parse(readFileSync(resolve(file), 'utf8'))
  const pool = new Pool({ connectionString: url })
  try {
    const db = drizzle(pool, { schema })
    const result = await importDatabase({ db, data, force, dryRun })
    console.log(`${result.dryRun ? 'Would import' : 'Imported'} ${Object.values(result.counts).reduce((a, b) => a + b, 0)} rows:`)
    for (const collection of COLLECTIONS) {
      console.log(`  ${collection}: ${result.counts[collection]}`)
    }
    console.log(`  story_documents: ${result.storyDocuments}`)
  }
  finally {
    await pool.end()
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  main().catch((error: any) => {
    console.error(error instanceof ImportError ? error.message : (error?.message || error))
    process.exitCode = error instanceof ImportError && error.code === 'TARGET_NOT_EMPTY' ? 2 : 1
  })
}