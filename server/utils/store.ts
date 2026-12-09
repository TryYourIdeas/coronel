import { randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
// Explicit (not Nitro auto-import) so the store stays importable from unit tests.
import { publishEvent } from './events'
import { SPRINT_DURATIONS, deriveEndDate, isValidSprintDate, sprintHasEnded } from '../../shared/sprints'
import { validateDescription } from '../../shared/validation'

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
] as const

export type Collection = (typeof COLLECTIONS)[number]

type Item = Record<string, any>
type DB = Record<Collection, Item[]>

export const FIELDS: Record<Collection, string[]> = {
  products: ['name', 'description'],
  documents: ['productId', 'name', 'type', 'url', 'notes'],
  applications: ['productId', 'name', 'description'],
  modules: ['applicationId', 'name', 'description'],
  components: ['moduleId', 'name', 'description'],
  epics: ['productId', 'title', 'description', 'status'],
  stories: ['epicId', 'title', 'description', 'status', 'applicationId', 'moduleId', 'componentId', 'documentIds', 'sprintId'],
  tasks: ['storyId', 'title', 'description', 'status'],
  sprints: ['goal', 'startDate', 'duration', 'active'],
  comments: ['entityType', 'entityId', 'author', 'text'],
}

export const REQUIRED: Record<Collection, string[]> = {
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
}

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

export function createItem(collection: Collection, data: Item): Item {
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
  load()[collection].push(item)
  save()
  publishEvent(collection, 'created', item)
  return item
}

export function updateItem(collection: Collection, id: string, data: Item): Item | undefined {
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
  save()
  publishEvent(collection, 'updated', item, changes)
  return item
}

export function deleteItem(collection: Collection, id: string): boolean {
  const data = load()
  const index = data[collection].findIndex(item => item.id === id)
  if (index === -1) return false
  data[collection].splice(index, 1)
  for (const child of CHILDREN[collection] ?? []) {
    for (const orphan of data[child.collection].filter(item => item[child.key] === id)) {
      deleteItem(child.collection, orphan.id)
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
  save()
  return true
}

function pick(collection: Collection, data: Item): Item {
  const out: Item = {}
  for (const field of FIELDS[collection]) {
    if (data[field] !== undefined) {
      out[field] = data[field]
    }
  }
  if (out.status !== undefined && out.status !== null && !STATUSES.includes(out.status)) {
    throw createError({ statusCode: 400, statusMessage: `Invalid status: ${out.status}` })
  }
  const descriptionProblem = validateDescription(out.description)
  if (descriptionProblem) {
    throw createError({ statusCode: 400, statusMessage: descriptionProblem })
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
