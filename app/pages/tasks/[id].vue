<script setup lang="ts">
import type { Application, AppModule, ComponentRecord, Epic, Product, Story, Task } from '~~/shared/types'
import { INVALID_TASK_APPLICATION_MESSAGE, taskAssociationState } from '~~/shared/task-associations'

const taskId = useRoute().params.id as string

const { data: task, refresh: refreshTask } = await useFetch<Task>(`/api/tasks/${taskId}`)
const { data: story } = await useAsyncData(
  `task-story-${taskId}`,
  () => (task.value?.storyId ? $fetch<Story>(`/api/stories/${task.value.storyId}`) : null),
  { watch: [task] },
)
const { data: epic } = await useAsyncData(
  `task-epic-${taskId}`,
  () => (story.value?.epicId ? $fetch<Epic>(`/api/epics/${story.value.epicId}`) : null),
  { watch: [story] },
)
const { data: product } = await useAsyncData(
  `task-product-${taskId}`,
  () => (epic.value?.productId ? $fetch<Product>(`/api/products/${epic.value.productId}`) : null),
  { watch: [epic] },
)

const { data: applications } = await useAsyncData(
  `task-applications-${taskId}`,
  () => (product.value ? $fetch<Application[]>('/api/applications', { query: { productId: product.value.id } }) : null),
  { watch: [product] },
)
const association = reactive({ applicationId: '', moduleId: '', componentId: '' })
const modules = ref<AppModule[]>([])
const components = ref<ComponentRecord[]>([])
const associationError = ref('')

watch([task, applications], ([currentTask, productApplications]) => {
  if (!currentTask) return
  const state = taskAssociationState(currentTask, productApplications)
  association.applicationId = state.applicationId
  association.moduleId = state.moduleId
  association.componentId = state.componentId
  if (state.invalidApplication) {
    associationError.value = INVALID_TASK_APPLICATION_MESSAGE
  }
  else if (associationError.value === INVALID_TASK_APPLICATION_MESSAGE) {
    associationError.value = ''
  }
}, { immediate: true })

watch(() => association.applicationId, async (applicationId) => {
  modules.value = applicationId
    ? await $fetch<AppModule[]>('/api/modules', { query: { applicationId } })
    : []
})

watch(() => association.moduleId, async (moduleId) => {
  components.value = moduleId
    ? await $fetch<ComponentRecord[]>('/api/components', { query: { moduleId } })
    : []
})

function onApplicationChange() {
  association.moduleId = ''
  association.componentId = ''
  associationError.value = ''
}

function onModuleChange() {
  association.componentId = ''
}

async function saveAssociation() {
  if (!association.applicationId) {
    associationError.value = 'Select the application this task modifies'
    return
  }
  associationError.value = ''
  try {
    await $fetch(`/api/tasks/${taskId}`, {
      method: 'PUT',
      body: {
        applicationId: association.applicationId,
        moduleId: association.moduleId || null,
        componentId: association.componentId || null,
      },
    })
    await refreshTask()
  }
  catch (err: any) {
    associationError.value = err?.data?.statusMessage ?? err?.message ?? 'Failed to save the associations'
  }
}

const applicationRecord = computed(() =>
  (applications.value ?? []).find(app => app.id === task.value?.applicationId) ?? null,
)
</script>

<template>
  <div v-if="task">
    <div class="breadcrumb">
      <NuxtLink to="/">Products</NuxtLink>
      <template v-if="product">
        <span class="sep">/</span>
        <NuxtLink :to="`/products/${product.id}`">{{ product.name }}</NuxtLink>
      </template>
      <template v-if="epic">
        <span class="sep">/</span>
        <NuxtLink :to="`/epics/${epic.id}`">{{ epic.title }}</NuxtLink>
      </template>
      <template v-if="story">
        <span class="sep">/</span>
        <NuxtLink :to="`/stories/${story.id}`">{{ story.title }}</NuxtLink>
      </template>
      <span class="sep">/</span>
      <span>{{ task.title }}</span>
    </div>

    <div class="page-header">
      <h1>{{ task.title }}</h1>
      <StatusSelect :status="task.status" collection="tasks" :id="task.id" @updated="refreshTask" />
    </div>
    <p v-if="task.description" class="muted">{{ task.description }}</p>

    <h2>Affected application</h2>
    <p v-if="product && applications && applications.length === 0" class="muted">
      This product has no applications yet.
      <NuxtLink :to="`/products/${product.id}`">Add an application</NuxtLink> before assigning this task.
    </p>
    <form class="card form-grid" @submit.prevent="saveAssociation">
      <label>
        Application (required)
        <select
          v-model="association.applicationId"
          :disabled="!!product && !!applications && applications.length === 0"
          @change="onApplicationChange"
        >
          <option value="" disabled>
            Select an application
          </option>
          <option v-for="app in applications ?? []" :key="app.id" :value="app.id">{{ app.name }}</option>
        </select>
      </label>
      <label>
        Module (optional)
        <select v-model="association.moduleId" :disabled="!association.applicationId" @change="onModuleChange">
          <option value="">— None —</option>
          <option v-for="mod in modules" :key="mod.id" :value="mod.id">{{ mod.name }}</option>
        </select>
      </label>
      <label>
        Component (optional)
        <select v-model="association.componentId" :disabled="!association.moduleId">
          <option value="">— None —</option>
          <option v-for="component in components" :key="component.id" :value="component.id">{{ component.name }}</option>
        </select>
      </label>
      <div class="section-actions">
        <button type="submit">Save associations</button>
      </div>
      <p v-if="associationError" class="error-message" role="alert">{{ associationError }}</p>
    </form>

    <h2>Repository</h2>
    <div class="card column-stack">
      <p v-if="!task.applicationId" class="muted">Select an application for this task to see its repository.</p>
      <template v-else-if="applicationRecord">
        <a
          v-if="applicationRecord.repositoryUrl"
          :href="applicationRecord.repositoryUrl"
          target="_blank"
          rel="noopener"
          class="button-link"
        >Open {{ applicationRecord.name }} repository</a>
        <p v-else class="muted">
          This application has no repository URL.
          <NuxtLink :to="`/applications/${applicationRecord.id}`">Add one</NuxtLink> before starting work.
        </p>
      </template>
      <p v-else class="muted">
        The task's current application is not part of this product.
        Save an application from this product to see its repository.
      </p>
    </div>

    <h2>Comments</h2>
    <CommentsSection entity-type="task" :entity-id="taskId" />
  </div>
  <div v-else>
    <h1>Task not found</h1>
    <NuxtLink to="/">Back to products</NuxtLink>
  </div>
</template>
