import { describe, expect, it } from 'vitest'
import { INVALID_TASK_APPLICATION_MESSAGE, taskAssociationState } from '../shared/task-associations'

const productApplications = [{ id: 'app-1' }, { id: 'app-2' }]

describe('taskAssociationState', () => {
  it('keeps an application that belongs to the product', () => {
    const state = taskAssociationState(
      { applicationId: 'app-1', moduleId: 'module-1', componentId: 'component-1' },
      productApplications,
    )

    expect(state).toEqual({
      applicationId: 'app-1',
      moduleId: 'module-1',
      componentId: 'component-1',
      invalidApplication: false,
    })
  })

  it('clears a cross-product application and its module/component', () => {
    const state = taskAssociationState(
      { applicationId: 'other-app', moduleId: 'other-module', componentId: 'other-component' },
      productApplications,
    )

    expect(state).toEqual({
      applicationId: '',
      moduleId: '',
      componentId: '',
      invalidApplication: true,
    })
    expect(INVALID_TASK_APPLICATION_MESSAGE).toMatch(/does not belong to this product/i)
  })

  it('clears association fields when the task has no application', () => {
    expect(taskAssociationState(
      { applicationId: null, moduleId: 'module-1', componentId: 'component-1' },
      productApplications,
    )).toEqual({
      applicationId: '',
      moduleId: '',
      componentId: '',
      invalidApplication: false,
    })
  })

  it('preserves the task values while the product applications are loading', () => {
    expect(taskAssociationState(
      { applicationId: 'app-1', moduleId: 'module-1', componentId: 'component-1' },
      null,
    )).toEqual({
      applicationId: 'app-1',
      moduleId: 'module-1',
      componentId: 'component-1',
      invalidApplication: false,
    })
  })

  it('flags an application when the product has no applications', () => {
    expect(taskAssociationState(
      { applicationId: 'app-1', moduleId: null, componentId: null },
      [],
    )).toEqual({
      applicationId: '',
      moduleId: '',
      componentId: '',
      invalidApplication: true,
    })
  })

  it('handles a missing task', () => {
    expect(taskAssociationState(null, productApplications)).toEqual({
      applicationId: '',
      moduleId: '',
      componentId: '',
      invalidApplication: false,
    })
  })
})