import { randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
// Explicit (not Nitro auto-import) so the store stays importable from unit tests.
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

type Item = Record<string, any>
type DB = Record<Collection, Item[]>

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

// Collections whose deletion also removes the comments attached to their items.
const COMMENTED: Partial<Record<Collection, string>> = {
  epics: 'epic',
  stories: 'story',
  tasks: 'task',
}

const CHILDREN: Partial<Record<Collection, { collection: Collection, key: string }[]>> = {
  products: [
    { collection: 'documents', key: 'productId' },
    { collection: 'applications', key: 'productId' },
    { collection: 'epics', key: 'productId' },
  ],
  applications: [{ collection: 'modules', key: 'applicationId' }],
  modules: [{ collection: 'components', key: 'moduleId' }],
  epics: [{ collection: 'stories', key: 'epicId' }],
  stories: [{ collection: 'tasks', key: 'storyId' }],
  projects: [
    { collection: 'questions', key: 'projectId' },
    { collection: 'results', key: 'projectId' },
    { collection: 'reports', key: 'projectId' },
  ],
  questions: [{ collection: 'results', key: 'questionId' }],
  reports: [{ collection: 'reportVersions', key: 'reportId' }],
}

const READ_ONLY_COLLECTIONS = new Set<Collection>(['reportVersions'])

// Resolved per call, not at module load: a working directory renamed while the
// server runs would otherwise leave us writing to the old path forever, and
// save() would silently recreate it as a second, divergent database.
function dataFilePath(): string {
  return process.env.DATA_FILE || join(process.cwd(), 'data', 'db.json')
}

let db: DB | null = null

function load(): DB {
  if (!db) {
    const file = dataFilePath()
    if (!existsSync(file)) {
      db = Object.fromEntries(COLLECTIONS.map(c => [c, []])) as DB
      return db
    }
    // Deliberately not caught: falling back to an empty DB here would let the
    // next save() overwrite the real data with nothing.
    db = JSON.parse(readFileSync(file, 'utf8')) as DB
    for (const collection of COLLECTIONS) {
      db[collection] ??= []
    }
  }
  return db
}

function save() {
  const file = dataFilePath()
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(load(), null, 2))
}

export function isCollection(name: string): name is Collection {
  return (COLLECTIONS as readonly string[]).includes(name)
}

export function listItems(collection: Collection, filter: Record<string, string> = {}): Item[] {
  return load()[collection].filter(item =>
    Object.entries(filter).every(([key, value]) => String(item[key] ?? '') === value),
  )
}

export function getItem(collection: Collection, id: string): Item | undefined {
  return load()[collection].find(item => item.id === id)
}

function assertNoOtherActiveSprint(excludeId?: string) {
  const active = load().sprints.find(sprint => sprint.active === true && sprint.id !== excludeId)
  if (active) {
    throw createError({
      statusCode: 409,
      statusMessage: `Sprint "${active.goal}" is already active; deactivate it first`,
    })
  }
}

function assertSprintAcceptsStories(sprintId: string) {
  const sprint = load().sprints.find(candidate => candidate.id === sprintId)
  if (!sprint) return
  const today = new Date().toISOString().slice(0, 10)
  if (sprintHasEnded(sprint.endDate, today)) {
    throw createError({
      statusCode: 409,
      statusMessage: `Sprint "${sprint.goal}" ended on ${sprint.endDate}; stories cannot be added to it`,
    })
  }
}

function assertStoryHasTasks(storyId: string) {
  if (load().tasks.some(task => task.storyId === storyId)) return
  throw createError({
    statusCode: 409,
    statusMessage: 'Story has no tasks; add at least one task before assigning it to a sprint',
  })
}

function assertProjectExists(projectId: string) {
  if (!getItem('projects', projectId)) {
    throw createError({ statusCode: 400, statusMessage: 'Project not found' })
  }
}

function assertReferencesAreStrings(value: unknown) {
  if (!Array.isArray(value) || !value.every(reference => typeof reference === 'string')) {
    throw createError({ statusCode: 400, statusMessage: 'references must be an array of strings' })
  }
}

function assertValidReportReferences(projectId: string, value: unknown) {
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
    const result = getItem('results', reference.resultId)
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

function snapshotReportVersion(report: Item) {
  load().reportVersions.push({
    id: randomUUID(),
    reportId: report.id,
    version: report.version,
    title: report.title,
    content: report.content ?? '',
    references: (report.references ?? []).map((reference: Item) => ({ ...reference })),
    createdAt: new Date().toISOString(),
  })
}

function assertTaskAssociations(
  applicationId: string | null | undefined,
  moduleId: string | null | undefined,
  componentId: string | null | undefined,
) {
  if (!applicationId) {
    throw createError({ statusCode: 400, statusMessage: 'Application is required' })
  }
  if (!getItem('applications', applicationId)) {
    throw createError({ statusCode: 400, statusMessage: 'Application not found' })
  }
  if (!moduleId) {
    if (componentId) {
      throw createError({ statusCode: 400, statusMessage: 'Component requires a module' })
    }
    return
  }
  const appModule = getItem('modules', moduleId)
  if (!appModule) {
    throw createError({ statusCode: 400, statusMessage: 'Module not found' })
  }
  if (appModule.applicationId !== applicationId) {
    throw createError({ statusCode: 400, statusMessage: 'Module must belong to the task application' })
  }
  if (!componentId) return
  const component = getItem('components', componentId)
  if (!component) {
    throw createError({ statusCode: 400, statusMessage: 'Component not found' })
  }
  if (component.moduleId !== moduleId) {
    throw createError({ statusCode: 400, statusMessage: 'Component must belong to the task module' })
  }
}

export function createItem(collection: Collection, data: Item): Item {
  if (READ_ONLY_COLLECTIONS.has(collection)) {
    throw createError({ statusCode: 403, statusMessage: 'Report versions are read-only' })
  }
  for (const field of REQUIRED[collection]) {
    const value = data[field]
    if (typeof value !== 'string' || !value.trim()) {
      throw createError({ statusCode: 400, statusMessage: `Field "${field}" is required` })
    }
  }
  const item: Item = { ...pick(collection, data), id: randomUUID(), createdAt: new Date().toISOString() }
  if (FIELDS[collection].includes('status') && !item.status) {
    item.status = 'backlog'
  }
  if (collection === 'stories') {
    if (!Array.isArray(item.documentIds)) item.documentIds = []
    if (item.sprintId === undefined) item.sprintId = null
    if (item.sprintId) {
      assertSprintAcceptsStories(item.sprintId)
      assertStoryHasTasks(item.id)
    }
  }
  if (collection === 'sprints') {
    if (typeof item.active !== 'boolean') item.active = false
    if (item.active) assertNoOtherActiveSprint()
    item.endDate = deriveEndDate(item.startDate, item.duration)
  }
  if (collection === 'questions') {
    assertProjectExists(item.projectId)
  }
  if (collection === 'tasks') {
    if (item.moduleId === undefined) item.moduleId = null
    if (item.componentId === undefined) item.componentId = null
    assertTaskAssociations(item.applicationId, item.moduleId, item.componentId)
  }
  if (collection === 'results') {
    assertProjectExists(item.projectId)
    const question = getItem('questions', item.questionId)
    if (!question) {
      throw createError({ statusCode: 400, statusMessage: 'Question not found' })
    }
    if (question.projectId !== item.projectId) {
      throw createError({ statusCode: 400, statusMessage: 'Result project must match its question' })
    }
    if (item.references === undefined) item.references = []
    assertReferencesAreStrings(item.references)
  }
  if (collection === 'reports') {
    assertProjectExists(item.projectId)
    if (item.content === undefined) item.content = ''
    if (typeof item.content !== 'string') {
      throw createError({ statusCode: 400, statusMessage: 'content must be text' })
    }
    if (item.references === undefined) item.references = []
    assertValidReportReferences(item.projectId, item.references)
    item.version = 1
  }
  load()[collection].push(item)
  if (collection === 'reports') snapshotReportVersion(item)
  save()
  publishEvent(collection, 'created', item)
  return item
}

export function updateItem(collection: Collection, id: string, data: Item): Item | undefined {
  if (READ_ONLY_COLLECTIONS.has(collection)) {
    throw createError({ statusCode: 403, statusMessage: 'Report versions are read-only' })
  }
  const item = getItem(collection, id)
  if (!item) return undefined
  const picked = pick(collection, data)
  if (collection === 'sprints') {
    if (picked.startDate !== undefined || picked.duration !== undefined) {
      picked.endDate = deriveEndDate(picked.startDate ?? item.startDate, picked.duration ?? item.duration)
    }
    if (picked.active === true && item.active !== true) {
      assertNoOtherActiveSprint(id)
    }
  }
  if (collection === 'questions' && picked.projectId !== undefined) {
    assertProjectExists(picked.projectId)
  }
  if (collection === 'tasks') {
    if (picked.applicationId !== undefined && picked.applicationId !== item.applicationId) {
      if (picked.moduleId === undefined) picked.moduleId = null
      if (picked.componentId === undefined) picked.componentId = null
    }
    if (picked.moduleId === null && picked.componentId === undefined) {
      picked.componentId = null
    }
    assertTaskAssociations(
      picked.applicationId !== undefined ? picked.applicationId : item.applicationId,
      picked.moduleId !== undefined ? picked.moduleId : item.moduleId,
      picked.componentId !== undefined ? picked.componentId : item.componentId,
    )
  }
  if (collection === 'stories' && picked.status !== undefined && picked.status !== 'backlog') {
    const unassociated = load().tasks.some(task => task.storyId === id && !task.applicationId)
    if (unassociated) {
      throw createError({
        statusCode: 409,
        statusMessage: 'All tasks must have an application before this story can leave backlog',
      })
    }
  }
  if (collection === 'results') {
    const projectId = picked.projectId ?? item.projectId
    const questionId = picked.questionId ?? item.questionId
    assertProjectExists(projectId)
    const question = getItem('questions', questionId)
    if (!question) {
      throw createError({ statusCode: 400, statusMessage: 'Question not found' })
    }
    if (question.projectId !== projectId) {
      throw createError({ statusCode: 400, statusMessage: 'Result project must match its question' })
    }
    if (picked.references !== undefined) assertReferencesAreStrings(picked.references)
  }
  if (collection === 'reports') {
    const projectId = picked.projectId ?? item.projectId
    assertProjectExists(projectId)
    if (picked.content !== undefined && typeof picked.content !== 'string') {
      throw createError({ statusCode: 400, statusMessage: 'content must be text' })
    }
    if (picked.references !== undefined) assertValidReportReferences(projectId, picked.references)
  }
  if (
    collection === 'stories'
    && picked.sprintId !== undefined && picked.sprintId !== null
    && item.sprintId && picked.sprintId !== item.sprintId
  ) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Story is already assigned to a sprint; remove it from that sprint first',
    })
  }
  if (
    collection === 'stories'
    && picked.sprintId !== undefined && picked.sprintId !== null
    && picked.sprintId !== item.sprintId
  ) {
    assertSprintAcceptsStories(picked.sprintId)
    assertStoryHasTasks(id)
  }
  const changes: Record<string, { from: any, to: any }> = {}
  for (const [key, value] of Object.entries(picked)) {
    if (item[key] !== value) changes[key] = { from: item[key] ?? null, to: value }
  }
  Object.assign(item, picked, { updatedAt: new Date().toISOString() })
  if (collection === 'reports') {
    item.version = (item.version ?? 0) + 1
    if (item.content === undefined) item.content = ''
    if (item.references === undefined) item.references = []
    snapshotReportVersion(item)
  }
  save()
  publishEvent(collection, 'updated', item, changes)
  return item
}

function removeItem(collection: Collection, id: string): boolean {
  const data = load()
  const index = data[collection].findIndex(item => item.id === id)
  if (index === -1) return false
  data[collection].splice(index, 1)
  for (const child of CHILDREN[collection] ?? []) {
    for (const orphan of data[child.collection].filter(item => item[child.key] === id)) {
      removeItem(child.collection, orphan.id)
    }
  }
  const commentType = COMMENTED[collection]
  if (commentType) {
    data.comments = data.comments.filter(
      comment => !(comment.entityType === commentType && comment.entityId === id),
    )
  }
  if (collection === 'sprints') {
    // Unlike structural references, a dangling sprintId would corrupt the
    // board's sprint/unscheduled filters, so it is pruned on delete.
    for (const story of data.stories) {
      if (story.sprintId === id) story.sprintId = null
    }
  }
  return true
}

export function deleteItem(collection: Collection, id: string): boolean {
  if (READ_ONLY_COLLECTIONS.has(collection)) {
    throw createError({ statusCode: 403, statusMessage: 'Report versions are read-only' })
  }
  const removed = removeItem(collection, id)
  if (removed) save()
  return removed
}

function pick(collection: Collection, data: Item): Item {
  const out: Item = {}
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
