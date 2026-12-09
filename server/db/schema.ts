import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'

export const statusEnum = pgEnum('entity_status', [
  'backlog',
  'todo',
  'in_progress',
  'finished',
  'done',
  'cancelled',
])

export const documentTypeEnum = pgEnum('document_type', [
  'specification',
  'design',
  'plan',
  'other',
])

export const sprintDurationEnum = pgEnum('sprint_duration', [
  'one_day',
  'one_week',
  'two_weeks',
  'three_weeks',
  'one_month',
])

export const commentEntityTypeEnum = pgEnum('comment_entity_type', ['epic', 'story', 'task'])

type ReportReference = { resultId: string, questionId: string, text: string }

function stamps() {
  return {
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }),
  }
}

export const products = pgTable('products', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  description: text('description'),
  ...stamps(),
})

export const documents = pgTable('documents', {
  id: uuid('id').primaryKey().defaultRandom(),
  productId: uuid('product_id').notNull().references(() => products.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  type: documentTypeEnum('type').notNull().default('specification'),
  url: text('url'),
  notes: text('notes'),
  ...stamps(),
}, t => [
  index('documents_product_idx').on(t.productId),
])

export const applications = pgTable('applications', {
  id: uuid('id').primaryKey().defaultRandom(),
  productId: uuid('product_id').notNull().references(() => products.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description'),
  repositoryUrl: text('repository_url'),
  ...stamps(),
}, t => [
  index('applications_product_idx').on(t.productId),
])

export const modules = pgTable('modules', {
  id: uuid('id').primaryKey().defaultRandom(),
  applicationId: uuid('application_id').notNull().references(() => applications.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description'),
  ...stamps(),
}, t => [
  index('modules_application_idx').on(t.applicationId),
])

export const components = pgTable('components', {
  id: uuid('id').primaryKey().defaultRandom(),
  moduleId: uuid('module_id').notNull().references(() => modules.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description'),
  ...stamps(),
}, t => [
  index('components_module_idx').on(t.moduleId),
])

export const epics = pgTable('epics', {
  id: uuid('id').primaryKey().defaultRandom(),
  productId: uuid('product_id').notNull().references(() => products.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  description: text('description'),
  status: statusEnum('status').notNull().default('backlog'),
  ...stamps(),
}, t => [
  index('epics_product_idx').on(t.productId),
  index('epics_status_idx').on(t.status),
])

export const sprints = pgTable('sprints', {
  id: uuid('id').primaryKey().defaultRandom(),
  goal: text('goal').notNull(),
  startDate: date('start_date', { mode: 'string' }).notNull(),
  duration: sprintDurationEnum('duration').notNull(),
  endDate: date('end_date', { mode: 'string' }).notNull(),
  active: boolean('active').notNull().default(false),
  ...stamps(),
}, t => [
  check('sprints_dates_check', sql`${t.endDate} >= ${t.startDate}`),
  uniqueIndex('uq_sprints_active').on(t.active).where(sql`${t.active} = true`),
])

export const stories = pgTable('stories', {
  id: uuid('id').primaryKey().defaultRandom(),
  epicId: uuid('epic_id').notNull().references(() => epics.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  description: text('description'),
  status: statusEnum('status').notNull().default('backlog'),
  applicationId: uuid('application_id').references(() => applications.id, { onDelete: 'set null' }),
  moduleId: uuid('module_id').references(() => modules.id, { onDelete: 'set null' }),
  componentId: uuid('component_id').references(() => components.id, { onDelete: 'set null' }),
  sprintId: uuid('sprint_id').references(() => sprints.id, { onDelete: 'set null' }),
  ...stamps(),
}, t => [
  index('stories_epic_idx').on(t.epicId),
  index('stories_sprint_idx').on(t.sprintId),
  index('stories_application_idx').on(t.applicationId),
  index('stories_status_idx').on(t.status),
])

export const storyDocuments = pgTable('story_documents', {
  storyId: uuid('story_id').notNull().references(() => stories.id, { onDelete: 'cascade' }),
  documentId: uuid('document_id').notNull().references(() => documents.id, { onDelete: 'cascade' }),
  position: integer('position').notNull().default(0),
}, t => [
  primaryKey({ columns: [t.storyId, t.documentId] }),
  index('story_documents_document_idx').on(t.documentId),
  check('story_documents_position_check', sql`${t.position} >= 0`),
])

export const tasks = pgTable('tasks', {
  id: uuid('id').primaryKey().defaultRandom(),
  storyId: uuid('story_id').notNull().references(() => stories.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  description: text('description'),
  status: statusEnum('status').notNull().default('backlog'),
  applicationId: uuid('application_id').references(() => applications.id, { onDelete: 'set null' }),
  moduleId: uuid('module_id').references(() => modules.id, { onDelete: 'set null' }),
  componentId: uuid('component_id').references(() => components.id, { onDelete: 'set null' }),
  ...stamps(),
}, t => [
  index('tasks_story_idx').on(t.storyId),
  index('tasks_application_idx').on(t.applicationId),
  index('tasks_status_idx').on(t.status),
])

export const comments = pgTable('comments', {
  id: uuid('id').primaryKey().defaultRandom(),
  entityType: commentEntityTypeEnum('entity_type').notNull(),
  entityId: uuid('entity_id').notNull(),
  epicId: uuid('epic_id').references(() => epics.id, { onDelete: 'cascade' }),
  storyId: uuid('story_id').references(() => stories.id, { onDelete: 'cascade' }),
  taskId: uuid('task_id').references(() => tasks.id, { onDelete: 'cascade' }),
  author: text('author').notNull(),
  text: text('text').notNull(),
  ...stamps(),
}, t => [
  index('comments_entity_idx').on(t.entityType, t.entityId),
  index('comments_epic_idx').on(t.epicId),
  index('comments_story_idx').on(t.storyId),
  index('comments_task_idx').on(t.taskId),
  check('comments_target_check', sql`
    (${t.entityType} = 'epic' AND ${t.epicId} IS NOT DISTINCT FROM ${t.entityId} AND ${t.storyId} IS NULL AND ${t.taskId} IS NULL)
    OR (${t.entityType} = 'story' AND ${t.storyId} IS NOT DISTINCT FROM ${t.entityId} AND ${t.epicId} IS NULL AND ${t.taskId} IS NULL)
    OR (${t.entityType} = 'task' AND ${t.taskId} IS NOT DISTINCT FROM ${t.entityId} AND ${t.epicId} IS NULL AND ${t.storyId} IS NULL)
  `),
])

export const projects = pgTable('projects', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  description: text('description'),
  owner: text('owner'),
  ...stamps(),
})

export const questions = pgTable('questions', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  description: text('description'),
  ...stamps(),
}, t => [
  index('questions_project_idx').on(t.projectId),
])

export const results = pgTable('results', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  questionId: uuid('question_id').notNull().references(() => questions.id, { onDelete: 'cascade' }),
  text: text('text').notNull(),
  references: jsonb('references').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  ...stamps(),
}, t => [
  index('results_project_idx').on(t.projectId),
  index('results_question_idx').on(t.questionId),
  check('results_references_check', sql`jsonb_typeof(${t.references}) = 'array'`),
])

export const reports = pgTable('reports', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  content: text('content').notNull().default(''),
  references: jsonb('references').$type<ReportReference[]>().notNull().default(sql`'[]'::jsonb`),
  version: integer('version').notNull().default(1),
  ...stamps(),
}, t => [
  index('reports_project_idx').on(t.projectId),
  check('reports_version_check', sql`${t.version} >= 1`),
  check('reports_references_check', sql`jsonb_typeof(${t.references}) = 'array'`),
])

export const reportVersions = pgTable('report_versions', {
  id: uuid('id').primaryKey().defaultRandom(),
  reportId: uuid('report_id').notNull().references(() => reports.id, { onDelete: 'cascade' }),
  version: integer('version').notNull(),
  title: text('title').notNull(),
  content: text('content').notNull().default(''),
  references: jsonb('references').$type<ReportReference[]>().notNull().default(sql`'[]'::jsonb`),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
}, t => [
  unique('uq_report_versions_version').on(t.reportId, t.version),
  index('report_versions_report_idx').on(t.reportId),
  check('report_versions_version_check', sql`${t.version} >= 1`),
  check('report_versions_references_check', sql`jsonb_typeof(${t.references}) = 'array'`),
])

export const schema = {
  products,
  documents,
  applications,
  modules,
  components,
  epics,
  sprints,
  stories,
  storyDocuments,
  tasks,
  comments,
  projects,
  questions,
  results,
  reports,
  reportVersions,
}