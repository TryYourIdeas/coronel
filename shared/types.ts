import type { SprintDuration } from './sprints'

export type { SprintDuration } from './sprints'

export type Status = 'backlog' | 'todo' | 'in_progress' | 'finished' | 'done' | 'cancelled'

export type DocumentType = 'specification' | 'design' | 'plan' | 'other'

export interface Product {
  id: string
  name: string
  description?: string
  createdAt: string
}

export interface DocumentRecord {
  id: string
  productId: string
  name: string
  type: DocumentType
  url?: string
  notes?: string
}

export interface Application {
  id: string
  productId: string
  name: string
  description?: string
  repositoryUrl?: string | null
}

export interface AppModule {
  id: string
  applicationId: string
  name: string
  description?: string
}

export interface ComponentRecord {
  id: string
  moduleId: string
  name: string
  description?: string
}

export interface Epic {
  id: string
  productId: string
  title: string
  description?: string
  status: Status
}

export interface Story {
  id: string
  epicId: string
  title: string
  description?: string
  status: Status
  applicationId?: string | null
  moduleId?: string | null
  componentId?: string | null
  documentIds: string[]
  sprintId?: string | null
}

export interface Sprint {
  id: string
  goal: string
  startDate: string
  duration: SprintDuration
  endDate: string
  active: boolean
  createdAt: string
}

export interface Task {
  id: string
  storyId: string
  title: string
  description?: string
  status: Status
  applicationId?: string | null
  moduleId?: string | null
  componentId?: string | null
}

export type CommentEntityType = 'epic' | 'story' | 'task'

export interface Comment {
  id: string
  entityType: CommentEntityType
  entityId: string
  author: string
  text: string
  createdAt: string
}

export interface BoardStory extends Story {
  epicTitle: string
  taskTotal: number
  taskDone: number
}

export interface ProductBoard {
  product: Product
  epics: Epic[]
  stories: BoardStory[]
}

export interface Project {
  id: string
  name: string
  description?: string
  owner?: string
  createdAt: string
}

export interface ResearchQuestion {
  id: string
  projectId: string
  title: string
  description?: string
  createdAt?: string
}

export interface ResearchResult {
  id: string
  projectId: string
  questionId: string
  text: string
  references: string[]
  createdAt?: string
}

export interface ReportReference {
  resultId: string
  questionId: string
  text: string
}

export interface WorkReport {
  id: string
  projectId: string
  title: string
  content: string
  references: ReportReference[]
  version: number
  createdAt?: string
  updatedAt?: string
}

export interface ReportVersion {
  id: string
  reportId: string
  version: number
  title: string
  content: string
  references: ReportReference[]
  createdAt: string
}
