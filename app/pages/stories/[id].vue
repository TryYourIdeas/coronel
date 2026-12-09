<script setup lang="ts">
import type {
  Application,
  AppModule,
  ComponentRecord,
  DocumentRecord,
  Epic,
  Product,
  Sprint,
  Story,
  Task,
} from '~~/shared/types'
import { sprintHasEnded } from '~~/shared/sprints'

const storyId = useRoute().params.id as string

const { data: story, refresh: refreshStory } = await useFetch<Story>(`/api/stories/${storyId}`)
const { data: tasks, refresh: refreshTasks } = await useFetch<Task[]>('/api/tasks', { query: { storyId } })

const { data: epic } = await useAsyncData(
  `story-epic-${storyId}`,
  () => (story.value?.epicId ? $fetch<Epic>(`/api/epics/${story.value.epicId}`) : null),
  { watch: [story] },
)
const { data: product } = await useAsyncData(
  `story-product-${storyId}`,
  () => (epic.value?.productId ? $fetch<Product>(`/api/products/${epic.value.productId}`) : null),
  { watch: [epic] },
)
const { data: applications } = await useAsyncData(
  `story-applications-${storyId}`,
  () => (product.value ? $fetch<Application[]>('/api/applications', { query: { productId: product.value.id } }) : null),
  { watch: [product] },
)
const { data: modules } = await useAsyncData(
  `story-modules-${storyId}`,
  () => (story.value?.applicationId ? $fetch<AppModule[]>('/api/modules', { query: { applicationId: story.value.applicationId } }) : null),
  { watch: [story] },
)
const { data: components } = await useAsyncData(
  `story-components-${storyId}`,
  () => (story.value?.moduleId ? $fetch<ComponentRecord[]>('/api/components', { query: { moduleId: story.value.moduleId } }) : null),
  { watch: [story] },
)
const { data: documents } = await useAsyncData(
  `story-documents-${storyId}`,
  () => (product.value ? $fetch<DocumentRecord[]>('/api/documents', { query: { productId: product.value.id } }) : null),
  { watch: [product] },
)
const { data: sprints } = await useFetch<Sprint[]>('/api/sprints')

const today = new Date().toISOString().slice(0, 10)
const sprintOptions = computed(() =>
  (sprints.value ?? []).filter(sprint =>
    !sprintHasEnded(sprint.endDate, today) || sprint.id === story.value?.sprintId,
  ),
)
const taskCount = computed(() => (tasks.value ?? []).length)
const hasTasks = computed(() => taskCount.value > 0)

const detailForm = reactive({ title: '', description: '' })
watchEffect(() => {
  if (story.value) {
    detailForm.title = story.value.title
    detailForm.description = story.value.description ?? ''
  }
})

async function saveDetails() {
  if (!detailForm.title.trim()) return
  await $fetch(`/api/stories/${storyId}`, {
    method: 'PUT',
    body: { title: detailForm.title.trim(), description: detailForm.description.trim() },
  })
  await refreshStory()
}

async function patchStory(fields: Partial<Story>) {
  await $fetch(`/api/stories/${storyId}`, { method: 'PUT', body: fields })
  await refreshStory()
}

function onApplicationChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value || null
  patchStory({ applicationId: value, moduleId: null, componentId: null })
}

function onModuleChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value || null
  patchStory({ moduleId: value, componentId: null })
}

function onComponentChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value || null
  patchStory({ componentId: value })
}

const sprintError = ref('')

async function onSprintChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value || null
  const current = story.value?.sprintId ?? null
  sprintError.value = ''
  try {
    // The API rejects a direct move between sprints; unassign first so the
    // story is never in two sprints and the single-sprint rule stays enforced
    // server-side.
    if (current && value && current !== value) {
      await $fetch(`/api/stories/${storyId}`, { method: 'PUT', body: { sprintId: null } })
    }
    await $fetch(`/api/stories/${storyId}`, { method: 'PUT', body: { sprintId: value } })
  }
  catch (err: any) {
    sprintError.value = err?.data?.statusMessage ?? err?.message ?? 'Failed to change sprint'
  }
  finally {
    await refreshStory()
  }
}

async function toggleDocument(docId: string) {
  const current = story.value?.documentIds ?? []
  const next = current.includes(docId) ? current.filter(id => id !== docId) : [...current, docId]
  await patchStory({ documentIds: next })
}

const taskForm = reactive({
  title: '',
  description: '',
  applicationId: '',
  moduleId: '',
  componentId: '',
})
const taskFormError = ref('')
const taskModules = ref<AppModule[]>([])
const taskComponents = ref<ComponentRecord[]>([])

const applicationName = (applicationId?: string | null) =>
  (applications.value ?? []).find(app => app.id === applicationId)?.name ?? applicationId ?? ''

async function onTaskApplicationChange() {
  taskForm.moduleId = ''
  taskForm.componentId = ''
  taskComponents.value = []
  taskModules.value = taskForm.applicationId
    ? await $fetch<AppModule[]>('/api/modules', { query: { applicationId: taskForm.applicationId } })
    : []
}

async function onTaskModuleChange() {
  taskForm.componentId = ''
  taskComponents.value = taskForm.moduleId
    ? await $fetch<ComponentRecord[]>('/api/components', { query: { moduleId: taskForm.moduleId } })
    : []
}

const { setAiContext, clearAiContext } = useAiContext()
const aiContextData = {
  kind: 'story' as const,
  getEntity: () => story.value as Record<string, any> | null,
  getChildren: () => (tasks.value ?? []) as Record<string, any>[],
  forms: { task: taskForm, details: detailForm },
  refresh: async () => {
    await Promise.all([refreshStory(), refreshTasks()])
  },
}
setAiContext(aiContextData)
onUnmounted(() => clearAiContext(aiContextData))

async function addTask() {
  if (!taskForm.title.trim()) return
  if (!taskForm.applicationId) {
    taskFormError.value = 'Select the application this task modifies'
    return
  }
  taskFormError.value = ''
  try {
    await $fetch('/api/tasks', {
      method: 'POST',
      body: {
        storyId,
        title: taskForm.title.trim(),
        description: taskForm.description.trim(),
        applicationId: taskForm.applicationId,
        moduleId: taskForm.moduleId || null,
        componentId: taskForm.componentId || null,
      },
    })
    Object.assign(taskForm, { title: '', description: '', applicationId: '', moduleId: '', componentId: '' })
    taskModules.value = []
    taskComponents.value = []
    await refreshTasks()
  }
  catch (err: any) {
    taskFormError.value = err?.data?.statusMessage ?? err?.message ?? 'Failed to create the task'
  }
}

async function removeTask(id: string) {
  if (!confirm('Delete this task?')) return
  await $fetch(`/api/tasks/${id}`, { method: 'DELETE' })
  await refreshTasks()
}
</script>

<template>
  <div v-if="story">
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
      <span class="sep">/</span>
      <span>{{ story.title }}</span>
    </div>

    <div class="page-header">
      <h1>{{ story.title }}</h1>
      <span class="badge status--backlog" :title="`Tasks in this story: ${taskCount}`">
        {{ taskCount }} {{ taskCount === 1 ? 'task' : 'tasks' }}
      </span>
      <StatusSelect :status="story.status" collection="stories" :id="story.id" @updated="refreshStory" />
    </div>

    <div class="card id-grid">
      <div class="id-item">
        <span class="muted">Epic</span>
        <div>
          <NuxtLink v-if="epic" :to="`/epics/${epic.id}`">{{ epic.title }}</NuxtLink>
          <code :title="story.epicId">{{ story.epicId }}</code>
        </div>
      </div>
      <div class="id-item">
        <span class="muted">Story ID</span>
        <div><code>{{ story.id }}</code></div>
      </div>
    </div>

    <h2>Details</h2>
    <form class="card" @submit.prevent="saveDetails">
      <div class="column-stack" style="gap: 0.75rem">
        <label>
          Title
          <input v-model="detailForm.title" required>
        </label>
        <label>
          Description
          <textarea v-model="detailForm.description" placeholder="Describe the story..." />
        </label>
        <div class="section-actions">
          <button type="submit">Save details</button>
        </div>
      </div>
    </form>

    <h2>Association</h2>
    <div class="card form-grid">
      <label>
        Application
        <select :value="story.applicationId ?? ''" @change="onApplicationChange">
          <option value="">— None —</option>
          <option v-for="app in applications ?? []" :key="app.id" :value="app.id">{{ app.name }}</option>
        </select>
      </label>
      <label>
        Module
        <select :value="story.moduleId ?? ''" :disabled="!story.applicationId" @change="onModuleChange">
          <option value="">— None —</option>
          <option v-for="mod in modules ?? []" :key="mod.id" :value="mod.id">{{ mod.name }}</option>
        </select>
      </label>
      <label>
        Component
        <select :value="story.componentId ?? ''" :disabled="!story.moduleId" @change="onComponentChange">
          <option value="">— None —</option>
          <option v-for="component in components ?? []" :key="component.id" :value="component.id">{{ component.name }}</option>
        </select>
      </label>
      <label>
        Sprint
        <select :value="story.sprintId ?? ''" :disabled="!story.sprintId && !hasTasks" @change="onSprintChange">
          <option value="">— Backlog (no sprint) —</option>
          <option v-for="sprint in sprintOptions" :key="sprint.id" :value="sprint.id">
            {{ sprint.goal }} ({{ sprint.startDate }} → {{ sprint.endDate }}){{ sprint.active ? ' · active' : '' }}{{ sprintHasEnded(sprint.endDate, today) ? ' · ended' : '' }}
          </option>
        </select>
        <span v-if="!story.sprintId && !hasTasks" class="muted">Add at least one task before planning this story in a sprint.</span>
      </label>
    </div>
    <p v-if="sprintError" class="error-message" role="alert">{{ sprintError }}</p>

    <h2>Attachments</h2>
    <div class="card">
      <ul v-if="documents?.length" class="check-list">
        <li v-for="doc in documents" :key="doc.id">
          <label>
            <input
              type="checkbox"
              :checked="story.documentIds?.includes(doc.id)"
              @change="toggleDocument(doc.id)"
            >
            <span>{{ doc.name }}</span>
            <span class="badge status--todo">{{ documentTypeLabel(doc.type) }}</span>
            <a v-if="doc.url" :href="doc.url" target="_blank" rel="noopener" class="muted">Open</a>
          </label>
        </li>
      </ul>
      <p v-else class="muted">
        No documents in this product yet.
        <NuxtLink v-if="product" :to="`/products/${product.id}`">Add documents on the product page</NuxtLink>.
      </p>
    </div>

    <h2>Tasks</h2>
    <form class="card form-stack" @submit.prevent="addTask">
      <label>
        Title
        <input v-model="taskForm.title" placeholder="Task title" required>
      </label>
      <label>
        Description
        <textarea v-model="taskForm.description" placeholder="Short description" />
      </label>
      <label>
        Application (required)
        <select v-model="taskForm.applicationId" @change="onTaskApplicationChange">
          <option value="" disabled>
            Select an application
          </option>
          <option v-for="app in applications ?? []" :key="app.id" :value="app.id">{{ app.name }}</option>
        </select>
      </label>
      <label>
        Module (optional)
        <select v-model="taskForm.moduleId" :disabled="!taskForm.applicationId" @change="onTaskModuleChange">
          <option value="">— None —</option>
          <option v-for="mod in taskModules" :key="mod.id" :value="mod.id">{{ mod.name }}</option>
        </select>
      </label>
      <label>
        Component (optional)
        <select v-model="taskForm.componentId" :disabled="!taskForm.moduleId">
          <option value="">— None —</option>
          <option v-for="component in taskComponents" :key="component.id" :value="component.id">{{ component.name }}</option>
        </select>
      </label>
      <p v-if="taskFormError" class="error-message" role="alert">{{ taskFormError }}</p>
      <div class="section-actions">
        <button type="submit">Add task</button>
      </div>
    </form>
    <ul v-if="tasks?.length" class="item-list">
      <li v-for="task in tasks" :key="task.id" class="card row">
        <div class="grow column-stack">
          <NuxtLink :to="`/tasks/${task.id}`"><strong>{{ task.title }}</strong></NuxtLink>
          <span v-if="task.description" class="muted">{{ task.description }}</span>
          <span v-if="task.applicationId" class="muted">App: {{ applicationName(task.applicationId) }}</span>
          <span v-else class="badge status--cancelled" title="This task has no application">No application</span>
        </div>
        <StatusSelect :status="task.status" collection="tasks" :id="task.id" @updated="refreshTasks" />
        <button class="danger" title="Delete task" @click="removeTask(task.id)">Delete</button>
      </li>
    </ul>
    <p v-else class="muted">No tasks yet.</p>

    <h2>Comments</h2>
    <CommentsSection entity-type="story" :entity-id="storyId" />
  </div>
  <div v-else>
    <h1>Story not found</h1>
    <NuxtLink to="/">Back to products</NuxtLink>
  </div>
</template>
