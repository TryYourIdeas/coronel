import { randomUUID } from 'node:crypto'
import { and, asc, eq, getTableColumns, inArray, isNull, ne, sql, type SQL } from 'drizzle-orm'
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core'
// Explicit (not Nitro auto-import) so the store stays importable from unit tests.
import { getDb } from '../db/client'
import { mapDbError } from '../db/errors'
import * as schema from '../db/schema'
import { isUuid } from '../../shared/ids'
import { publishEvent } from './events'
import { SPRINT_DURATIONS, deriveEndDate, isValidSprintDate, sprintHasEnded } from '../../shared/sprints'
import { validateDescription, validateRepositoryUrl } from '../../shared/validation'

export const COLLECTIONS = [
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

export type Collection = (typeof COLLECTIONS)[number]

type Row = Record<string, any>
type Executor = any

export const FIELDS: Record<Collection, string[]> = {
  products: ['name', 'description'],
  documents: ['productId', 'name', 'type', 'url', 'notes'],
  applications: ['productId', 'name', 'description', 'repositoryUrl'],
  modules: ['applicationId', 'name', 'description'],
  components: ['moduleId', 'name', 'description'],
  epics: ['productId', 'title', 'description', 'status'],
  stories: ['epicId', 'title', 'description', 'status', 'applicationId', 'moduleId', 'componentId', 'documentIds', 'sprintId'],
  tasks: ['storyId', 'title', 'description', 'status', 'applicationId', 'moduleId', 'componentId'],
  sprints: ['goal', 'startDate', 'duration', 'active'],
  comments: ['entityType', 'entityId', 'author', 'text'],
  projects: ['name', 'description', 'owner'],
  questions: ['projectId', 'title', 'description'],
  results: ['projectId', 'questionId', 'text', 'references'],
  reports: ['projectId', 'title', 'content', 'references'],
  reportVersions: ['reportId', 'version', 'title', 'content', 'references'],
}

export const REQUIRED: Record<Collection, string[]> = {
  products: ['name'],
  documents: ['productId', 'name'],
  applications: ['productId', 'name'],
  modules: ['applicationId', 'name'],
  components: ['moduleId', 'name'],
  epics: ['productId', 'title'],
  stories: ['epicId', 'title'],
  tasks: ['storyId', 'title', 'applicationId'],
  sprints: ['goal', 'startDate', 'duration'],
  comments: ['entityType', 'entityId', 'author', 'text'],
  projects: ['name'],
  questions: ['projectId', 'title'],
  results: ['projectId', 'questionId', 'text'],
  reports: ['projectId', 'title'],
  reportVersions: [],
}

export const STATUSES = ['backlog', 'todo', 'in_progress', 'finished', 'done', 'cancelled']

export const COMMENT_ENTITY_TYPES = ['epic', 'story', 'task']

const READ_ONLY_COLLECTIONS = new Set<Collection>(['reportVersions'])

const COMMENT_COLLECTIONS = {
  epic: 'epics',
  story: 'stories',
  task: 'tasks',
} as const satisfies Record<string, Collection>

const TABLES = {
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
} as const satisfies Record<Collection, PgTable>

const COLUMNS = Object.fromEntries(
  COLLECTIONS.map(collection => [
    collection,
    getTableColumns(TABLES[collection]) as Record<string, PgColumn>,
  ]),
) as Record<Collection, Record<string, PgColumn>>

const HIDDEN_FIELDS: Partial<Record<Collection, string[]>> = {
  comments: ['epicId', 'storyId', 'taskId'],
}

export function isCollection(name: string): name is Collection {
  return (COLLECTIONS as readonly string[]).includes(name)
}

async function selectRows(exec: Executor, collection: Collection, where?: SQL): Promise<Row[]> {
  const table = TABLES[collection] as any
  let query = exec.select().from(table)
  if (where) query = query.where(where)
  const columns = COLUMNS[collection]
  query = collection === 'reportVersions'
    ? query.orderBy(asc(columns.version))
    : query.orderBy(asc(columns.createdAt), asc(columns.id))
  return await query as Row[]
}

async function selectOne(exec: Executor, collection: Collection, id: string): Promise<Row | undefined> {
  const table = TABLES[collection] as any
  const [row] = await exec.select().from(table).where(eq(COLUMNS[collection].id, id)).limit(1)
  return row as Row | undefined
}

async function selectOneForUpdate(exec: Executor, collection: Collection, id: string): Promise<Row | undefined> {
  const table = TABLES[collection] as any
  const [row] = await exec.select().from(table).where(eq(COLUMNS[collection].id, id)).limit(1).for('update')
  return row as Row | undefined
}

async function insertRow(exec: Executor, collection: Collection, values: Row): Promise<Row> {
  const [row] = await exec.insert(TABLES[collection] as any).values(values).returning()
  return row as Row
}

async function updateRow(exec: Executor, collection: Collection, id: string, values: Row): Promise<Row | undefined> {
  const [row] = await exec.update(TABLES[collection] as any).set(values)
    .where(eq(COLUMNS[collection].id, id)).returning()
  return row as Row | undefined
}

async function deleteRow(exec: Executor, collection: Collection, id: string): Promise<boolean> {
  const rows = await exec.delete(TABLES[collection] as any)
    .where(eq(COLUMNS[collection].id, id)).returning({ id: COLUMNS[collection].id })
  return rows.length > 0
}

function serialize(collection: Collection, row: Row): Row {
  const hidden = new Set(HIDDEN_FIELDS[collection] ?? [])
  const out: Row = {}
  for (const key of Object.keys(COLUMNS[collection])) {
    if (hidden.has(key)) continue
    let value = row[key]
    if (value instanceof Date) value = value.toISOString()
    if ((collection === 'sprints') && (key === 'startDate' || key === 'endDate') && value) {
      value = String(value).slice(0, 10)
    }
    if (key === 'updatedAt' && value == null) continue
    out[key] = value ?? null
  }
  if (collection === 'stories') out.documentIds = row.documentIds ?? []
  return out
}

async function hydrateDocumentIds(exec: Executor, rows: Row[]): Promise<Row[]> {
  if (!rows.length) return rows
  const ids = rows.map(row => row.id)
  const links = await exec.select().from(schema.storyDocuments)
    .where(inArray(schema.storyDocuments.storyId, ids))
    .orderBy(asc(schema.storyDocuments.position), asc(schema.storyDocuments.documentId))
  const byStory = new Map<string, string[]>()
  for (const link of links) {
    const list = byStory.get(link.storyId) ?? []
    list.push(link.documentId)
    byStory.set(link.storyId, list)
  }
  return rows.map(row => ({ ...row, documentIds: byStory.get(row.id) ?? [] }))
}

async function serializeRows(exec: Executor, collection: Collection, rows: Row[]): Promise<Row[]> {
  const hydrated = collection === 'stories' ? await hydrateDocumentIds(exec, rows) : rows
  return hydrated.map(row => serialize(collection, row))
}

async function serializeOne(exec: Executor, collection: Collection, row: Row): Promise<Row> {
  const [serialized] = await serializeRows(exec, collection, [row])
  return serialized
}

function filterCondition(collection: Collection, key: string, raw: string): SQL | null {
  if (HIDDEN_FIELDS[collection]?.includes(key)) return null
  const column = COLUMNS[collection][key]
  if (!column) return null

  const enumValues = (column as any).enumValues
  if (Array.isArray(enumValues)) {
    return enumValues.includes(raw) ? eq(column, raw) : null
  }

  switch (column.columnType) {
    case 'PgUUID':
      return isUuid(raw) ? eq(column, raw) : null
    case 'PgBoolean':
      return raw === 'true' || raw === 'false' ? eq(column, raw === 'true') : null
    case 'PgInteger':
      return /^-?\d+$/.test(raw) ? eq(column, Number(raw)) : null
    case 'PgTimestamp': {
      const date = new Date(raw)
      return Number.isNaN(date.getTime()) ? null : eq(column, date)
    }
    case 'PgDate':
      return isValidSprintDate(raw) ? eq(column, raw) : null
    default:
      return eq(column, raw)
  }
}

export async function listItems(collection: Collection, filter: Record<string, string> = {}): Promise<Row[]> {
  const conditions: SQL[] = []
  for (const [key, value] of Object.entries(filter)) {
    const condition = filterCondition(collection, key, value)
    if (!condition) return []
    conditions.push(condition)
  }
  const where = conditions.length ? and(...conditions) : undefined
  const rows = await selectRows(getDb(), collection, where)
  return await serializeRows(getDb(), collection, rows)
}

export async function getItem(collection: Collection, id: string): Promise<Row | undefined> {
  if (!isUuid(id)) return undefined
  const row = await selectOne(getDb(), collection, id)
  if (!row) return undefined
  return await serializeOne(getDb(), collection, row)
}

async function assertNoOtherActiveSprint(exec: Executor, excludeId?: string) {
  const active = await exec.select().from(schema.sprints)
    .where(excludeId
      ? and(eq(schema.sprints.active, true), ne(schema.sprints.id, excludeId))
      : eq(schema.sprints.active, true))
    .limit(1)
  if (active.length) {
    throw createError({
      statusCode: 409,
      statusMessage: `Sprint "${active[0].goal}" is already active; deactivate it first`,
    })
  }
}

async function assertSprintAcceptsStories(exec: Executor, sprintId: string) {
  if (!isUuid(sprintId)) return
  const [sprint] = await exec.select().from(schema.sprints).where(eq(schema.sprints.id, sprintId)).limit(1)
  if (!sprint) return
  const today = new Date().toISOString().slice(0, 10)
  if (sprintHasEnded(sprint.endDate, today)) {
    throw createError({
      statusCode: 409,
      statusMessage: `Sprint "${sprint.goal}" ended on ${sprint.endDate}; stories cannot be added to it`,
    })
  }
}

async function assertStoryHasTasks(exec: Executor, storyId: string) {
  const [task] = await exec.select({ id: schema.tasks.id }).from(schema.tasks)
    .where(eq(schema.tasks.storyId, storyId)).limit(1)
  if (task) return
  throw createError({
    statusCode: 409,
    statusMessage: 'Story has no tasks; add at least one task before assigning it to a sprint',
  })
}

async function assertProjectExists(exec: Executor, projectId: string) {
  if (!isUuid(projectId) || !(await selectOne(exec, 'projects', projectId))) {
    throw createError({ statusCode: 400, statusMessage: 'Project not found' })
  }
}

function assertReferencesAreStrings(value: unknown) {
  if (!Array.isArray(value) || !value.every(reference => typeof reference === 'string')) {
    throw createError({ statusCode: 400, statusMessage: 'references must be an array of strings' })
  }
}

async function assertValidReportReferences(exec: Executor, projectId: string, value: unknown) {
  if (!Array.isArray(value)) {
    throw createError({ statusCode: 400, statusMessage: 'references must be an array' })
  }
  for (const reference of value) {
    if (
      !reference || typeof reference !== 'object'
      || typeof reference.resultId !== 'string'
      || typeof reference.questionId !== 'string'
      || typeof reference.text !== 'string'
    ) {
      throw createError({ statusCode: 400, statusMessage: 'Each reference needs resultId, questionId and text' })
    }
    const result = isUuid(reference.resultId) ? await selectOne(exec, 'results', reference.resultId) : undefined
    if (!result) {
      throw createError({ statusCode: 400, statusMessage: 'Reference result not found' })
    }
    if (result.projectId !== projectId) {
      throw createError({ statusCode: 400, statusMessage: 'Reference result belongs to another project' })
    }
    if (result.questionId !== reference.questionId) {
      throw createError({ statusCode: 400, statusMessage: 'Reference question does not match its result' })
    }
  }
}

async function assertTaskAssociations(
  exec: Executor,
  applicationId: string | null | undefined,
  moduleId: string | null | undefined,
  componentId: string | null | undefined,
) {
  if (!applicationId) {
    throw createError({ statusCode: 400, statusMessage: 'Application is required' })
  }
  const application = isUuid(applicationId) ? await selectOne(exec, 'applications', applicationId) : undefined
  if (!application) {
    throw createError({ statusCode: 400, statusMessage: 'Application not found' })
  }
  if (!moduleId) {
    if (componentId) {
      throw createError({ statusCode: 400, statusMessage: 'Component requires a module' })
    }
    return
  }
  const appModule = isUuid(moduleId) ? await selectOne(exec, 'modules', moduleId) : undefined
  if (!appModule) {
    throw createError({ statusCode: 400, statusMessage: 'Module not found' })
  }
  if (appModule.applicationId !== applicationId) {
    throw createError({ statusCode: 400, statusMessage: 'Module must belong to the task application' })
  }
  if (!componentId) return
  const component = isUuid(componentId) ? await selectOne(exec, 'components', componentId) : undefined
  if (!component) {
    throw createError({ statusCode: 400, statusMessage: 'Component not found' })
  }
  if (component.moduleId !== moduleId) {
    throw createError({ statusCode: 400, statusMessage: 'Component must belong to the task module' })
  }
}

async function assertCommentTarget(exec: Executor, entityType: string, entityId: string) {
  const collection = COMMENT_COLLECTIONS[entityType as keyof typeof COMMENT_COLLECTIONS]
  if (!collection || !isUuid(entityId) || !(await selectOne(exec, collection, entityId))) {
    throw createError({ statusCode: 400, statusMessage: `Invalid comment target: ${entityType} ${entityId}` })
  }
}

function commentTargetColumns(entityType: string, entityId: string): Row {
  return {
    epicId: entityType === 'epic' ? entityId : null,
    storyId: entityType === 'story' ? entityId : null,
    taskId: entityType === 'task' ? entityId : null,
  }
}

function dbValues(collection: Collection, values: Row): Row {
  const out: Row = {}
  for (const [key, value] of Object.entries(values)) {
    if (key === 'documentIds') continue
    if (key in COLUMNS[collection]) out[key] = value
  }
  return out
}

async function replaceStoryDocuments(exec: Executor, storyId: string, documentIds: unknown) {
  await exec.delete(schema.storyDocuments).where(eq(schema.storyDocuments.storyId, storyId))
  if (!Array.isArray(documentIds) || !documentIds.length) return
  await exec.insert(schema.storyDocuments).values(
    documentIds.map((documentId, position) => ({ storyId, documentId, position })),
  )
}

async function snapshotReportVersion(exec: Executor, report: Row) {
  await exec.insert(schema.reportVersions).values({
    reportId: report.id,
    version: report.version,
    title: report.title,
    content: report.content ?? '',
    references: report.references ?? [],
  })
}

export async function createItem(collection: Collection, data: Row): Promise<Row> {
  if (READ_ONLY_COLLECTIONS.has(collection)) {
    throw createError({ statusCode: 403, statusMessage: 'Report versions are read-only' })
  }
  for (const field of REQUIRED[collection]) {
    const value = data[field]
    if (typeof value !== 'string' || !value.trim()) {
      throw createError({ statusCode: 400, statusMessage: `Field "${field}" is required` })
    }
  }

  const item: Row = { ...pick(collection, data), id: randomUUID(), createdAt: new Date() }
  if (FIELDS[collection].includes('status') && !item.status) item.status = 'backlog'
  if (collection === 'stories') {
    if (!Array.isArray(item.documentIds)) item.documentIds = []
    if (item.sprintId === undefined) item.sprintId = null
  }
  if (collection === 'sprints') {
    if (typeof item.active !== 'boolean') item.active = false
    item.endDate = deriveEndDate(item.startDate, item.duration)
  }
  if (collection === 'tasks') {
    if (item.moduleId === undefined) item.moduleId = null
    if (item.componentId === undefined) item.componentId = null
  }
  if (collection === 'results' && item.references === undefined) item.references = []
  if (collection === 'reports') {
    if (item.content === undefined) item.content = ''
    if (typeof item.content !== 'string') {
      throw createError({ statusCode: 400, statusMessage: 'content must be text' })
    }
    if (item.references === undefined) item.references = []
    item.version = 1
  }

  try {
    const created = await getDb().transaction(async (tx: Executor) => {
      if (collection === 'stories' && item.sprintId) {
        await assertSprintAcceptsStories(tx, item.sprintId)
        await assertStoryHasTasks(tx, item.id)
      }
      if (collection === 'sprints' && item.active) {
        await assertNoOtherActiveSprint(tx, item.id)
      }
      if (collection === 'questions') {
        await assertProjectExists(tx, item.projectId)
      }
      if (collection === 'tasks') {
        await assertTaskAssociations(tx, item.applicationId, item.moduleId, item.componentId)
      }
      if (collection === 'results') {
        await assertProjectExists(tx, item.projectId)
        const question = isUuid(item.questionId) ? await selectOne(tx, 'questions', item.questionId) : undefined
        if (!question) {
          throw createError({ statusCode: 400, statusMessage: 'Question not found' })
        }
        if (question.projectId !== item.projectId) {
          throw createError({ statusCode: 400, statusMessage: 'Result project must match its question' })
        }
        assertReferencesAreStrings(item.references)
      }
      if (collection === 'reports') {
        await assertProjectExists(tx, item.projectId)
        await assertValidReportReferences(tx, item.projectId, item.references)
      }
      if (collection === 'comments') {
        await assertCommentTarget(tx, item.entityType, item.entityId)
      }

      const values = dbValues(collection, item)
      if (collection === 'comments') Object.assign(values, commentTargetColumns(item.entityType, item.entityId))
      const row = await insertRow(tx, collection, values)
      if (collection === 'stories') await replaceStoryDocuments(tx, row.id, item.documentIds)
      if (collection === 'reports') await snapshotReportVersion(tx, row)
      return await serializeOne(tx, collection, row)
    })

    publishEvent(collection, 'created', created)
    return created
  }
  catch (err) {
    return mapDbError(err)
  }
}

export async function updateItem(collection: Collection, id: string, data: Row): Promise<Row | undefined> {
  if (READ_ONLY_COLLECTIONS.has(collection)) {
    throw createError({ statusCode: 403, statusMessage: 'Report versions are read-only' })
  }
  if (!isUuid(id)) return undefined

  const picked = pick(collection, data)

  try {
    const outcome = await getDb().transaction(async (tx: Executor) => {
      const before = await selectOneForUpdate(tx, collection, id)
      if (!before) return undefined
      const beforeSerialized = await serializeOne(tx, collection, before)

      const values: Row = dbValues(collection, picked)
      let documentIds: unknown

      if (collection === 'stories' && picked.documentIds !== undefined) {
        documentIds = picked.documentIds
      }
      if (collection === 'sprints') {
        if (picked.startDate !== undefined || picked.duration !== undefined) {
          values.endDate = deriveEndDate(picked.startDate ?? before.startDate, picked.duration ?? before.duration)
        }
        if (picked.active === true && before.active !== true) {
          await assertNoOtherActiveSprint(tx, id)
        }
      }
      if (collection === 'questions' && picked.projectId !== undefined) {
        await assertProjectExists(tx, picked.projectId)
      }
      if (collection === 'tasks') {
        if (picked.applicationId !== undefined && picked.applicationId !== before.applicationId) {
          if (picked.moduleId === undefined) {
            picked.moduleId = null
            values.moduleId = null
          }
          if (picked.componentId === undefined) {
            picked.componentId = null
            values.componentId = null
          }
        }
        if (picked.moduleId === null && picked.componentId === undefined) {
          picked.componentId = null
          values.componentId = null
        }
        await assertTaskAssociations(
          tx,
          picked.applicationId !== undefined ? picked.applicationId : before.applicationId,
          picked.moduleId !== undefined ? picked.moduleId : before.moduleId,
          picked.componentId !== undefined ? picked.componentId : before.componentId,
        )
      }
      if (collection === 'stories' && picked.status !== undefined && picked.status !== 'backlog') {
        const [unassociated] = await tx.select({ id: schema.tasks.id }).from(schema.tasks)
          .where(and(eq(schema.tasks.storyId, id), isNull(schema.tasks.applicationId)))
          .limit(1)
        if (unassociated) {
          throw createError({
            statusCode: 409,
            statusMessage: 'All tasks must have an application before this story can leave backlog',
          })
        }
      }
      if (collection === 'results') {
        const projectId = picked.projectId ?? before.projectId
        const questionId = picked.questionId ?? before.questionId
        await assertProjectExists(tx, projectId)
        const question = isUuid(questionId) ? await selectOne(tx, 'questions', questionId) : undefined
        if (!question) {
          throw createError({ statusCode: 400, statusMessage: 'Question not found' })
        }
        if (question.projectId !== projectId) {
          throw createError({ statusCode: 400, statusMessage: 'Result project must match its question' })
        }
        if (picked.references !== undefined) assertReferencesAreStrings(picked.references)
      }
      if (collection === 'reports') {
        const projectId = picked.projectId ?? before.projectId
        await assertProjectExists(tx, projectId)
        if (picked.content !== undefined && typeof picked.content !== 'string') {
          throw createError({ statusCode: 400, statusMessage: 'content must be text' })
        }
        if (picked.references !== undefined) {
          await assertValidReportReferences(tx, projectId, picked.references)
        }
      }
      if (collection === 'comments' && (picked.entityType !== undefined || picked.entityId !== undefined)) {
        const entityType = picked.entityType ?? before.entityType
        const entityId = picked.entityId ?? before.entityId
        await assertCommentTarget(tx, entityType, entityId)
        Object.assign(values, commentTargetColumns(entityType, entityId))
      }
      if (
        collection === 'stories'
        && picked.sprintId !== undefined && picked.sprintId !== null
        && before.sprintId && picked.sprintId !== before.sprintId
      ) {
        throw createError({
          statusCode: 409,
          statusMessage: 'Story is already assigned to a sprint; remove it from that sprint first',
        })
      }
      if (
        collection === 'stories'
        && picked.sprintId !== undefined && picked.sprintId !== null
        && picked.sprintId !== before.sprintId
      ) {
        await assertSprintAcceptsStories(tx, picked.sprintId)
        await assertStoryHasTasks(tx, id)
      }

      const changes: Record<string, { from: any, to: any }> = {}
      for (const [key, value] of Object.entries(picked)) {
        const previous = beforeSerialized[key] ?? null
        const same = Array.isArray(value)
          ? JSON.stringify(previous) === JSON.stringify(value)
          : previous === value
        if (!same) changes[key] = { from: previous, to: value }
      }

      values.updatedAt = new Date()
      if (collection === 'reports') {
        values.version = sql`${schema.reports.version} + 1`
      }
      const row = await updateRow(tx, collection, id, values)
      if (!row) return undefined
      if (collection === 'stories' && documentIds !== undefined) {
        await replaceStoryDocuments(tx, id, documentIds)
      }
      if (collection === 'reports') {
        await snapshotReportVersion(tx, row)
      }
      const updated = await serializeOne(tx, collection, row)
      return { updated, changes }
    })

    if (!outcome) return undefined
    publishEvent(collection, 'updated', outcome.updated, outcome.changes)
    return outcome.updated
  }
  catch (err) {
    return mapDbError(err)
  }
}

export async function deleteItem(collection: Collection, id: string): Promise<boolean> {
  if (READ_ONLY_COLLECTIONS.has(collection)) {
    throw createError({ statusCode: 403, statusMessage: 'Report versions are read-only' })
  }
  if (!isUuid(id)) return false
  try {
    return await deleteRow(getDb(), collection, id)
  }
  catch (err) {
    return mapDbError(err)
  }
}

function pick(collection: Collection, data: Row): Row {
  const out: Row = {}
  for (const field of FIELDS[collection]) {
    if (data[field] !== undefined) {
      out[field] = data[field]
    }
  }
  for (const field of REQUIRED[collection]) {
    if (out[field] !== undefined && (typeof out[field] !== 'string' || !out[field].trim())) {
      throw createError({ statusCode: 400, statusMessage: `Field "${field}" is required` })
    }
  }
  if (out.status !== undefined && out.status !== null && !STATUSES.includes(out.status)) {
    throw createError({ statusCode: 400, statusMessage: `Invalid status: ${out.status}` })
  }
  const descriptionProblem = validateDescription(out.description)
  if (descriptionProblem) {
    throw createError({ statusCode: 400, statusMessage: descriptionProblem })
  }
  const repositoryProblem = validateRepositoryUrl(out.repositoryUrl)
  if (repositoryProblem) {
    throw createError({ statusCode: 400, statusMessage: repositoryProblem })
  }
  if (out.documentIds !== undefined && !Array.isArray(out.documentIds)) {
    throw createError({ statusCode: 400, statusMessage: 'documentIds must be an array' })
  }
  if (out.entityType !== undefined && !COMMENT_ENTITY_TYPES.includes(out.entityType)) {
    throw createError({ statusCode: 400, statusMessage: `Invalid entityType: ${out.entityType}` })
  }
  if (out.duration !== undefined && !(SPRINT_DURATIONS as readonly string[]).includes(out.duration)) {
    throw createError({ statusCode: 400, statusMessage: `Invalid duration: ${out.duration}` })
  }
  if (out.startDate !== undefined && (typeof out.startDate !== 'string' || !isValidSprintDate(out.startDate))) {
    throw createError({ statusCode: 400, statusMessage: 'startDate must be a valid YYYY-MM-DD date' })
  }
  if (out.active !== undefined && typeof out.active !== 'boolean') {
    throw createError({ statusCode: 400, statusMessage: 'active must be a boolean' })
  }
  return out
}