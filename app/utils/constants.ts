import type { DocumentType, Status } from '~~/shared/types'

export const STATUSES: { value: Status, label: string }[] = [
  { value: 'backlog', label: 'Backlog' },
  { value: 'todo', label: 'To Do' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'finished', label: 'Finished' },
  { value: 'done', label: 'Done' },
  { value: 'cancelled', label: 'Cancelled' },
]

export const DOCUMENT_TYPES: { value: DocumentType, label: string }[] = [
  { value: 'specification', label: 'Specification' },
  { value: 'design', label: 'Design' },
  { value: 'plan', label: 'Plan' },
  { value: 'other', label: 'Other' },
]

export function statusLabel(value: string): string {
  return STATUSES.find(s => s.value === value)?.label ?? value
}

export function documentTypeLabel(value: string): string {
  return DOCUMENT_TYPES.find(t => t.value === value)?.label ?? value
}
