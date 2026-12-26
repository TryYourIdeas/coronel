import type { Application, Task } from './types'

export const INVALID_TASK_APPLICATION_MESSAGE =
  "The task's current application does not belong to this product. Select an application from this product."

export interface TaskAssociationState {
  applicationId: string
  moduleId: string
  componentId: string
  invalidApplication: boolean
}

type TaskAssociationFields = Pick<Task, 'applicationId' | 'moduleId' | 'componentId'>

export function taskAssociationState(
  task: TaskAssociationFields | null | undefined,
  productApplications: Pick<Application, 'id'>[] | null | undefined,
): TaskAssociationState {
  const applicationId = task?.applicationId ?? ''
  if (!applicationId) {
    return { applicationId: '', moduleId: '', componentId: '', invalidApplication: false }
  }
  if (!productApplications) {
    return {
      applicationId,
      moduleId: task?.moduleId ?? '',
      componentId: task?.componentId ?? '',
      invalidApplication: false,
    }
  }
  if (!productApplications.some(application => application.id === applicationId)) {
    return { applicationId: '', moduleId: '', componentId: '', invalidApplication: true }
  }
  return {
    applicationId,
    moduleId: task?.moduleId ?? '',
    componentId: task?.componentId ?? '',
    invalidApplication: false,
  }
}