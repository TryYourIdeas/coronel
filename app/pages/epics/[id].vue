<script setup lang="ts">
import type { Epic, Product, Story, Task } from '~~/shared/types'
import { DESCRIPTION_MAX_LENGTH, validateDescription } from '~~/shared/validation'
import { taskCountsByStory } from '~~/shared/boards'

const epicId = useRoute().params.id as string

const { data: epic, refresh: refreshEpic } = await useFetch<Epic>(`/api/epics/${epicId}`)
const { data: product } = await useAsyncData(
  `epic-product-${epicId}`,
  () => (epic.value?.productId ? $fetch<Product>(`/api/products/${epic.value.productId}`) : null),
  { watch: [epic] },
)
const { data: stories, refresh } = await useFetch<Story[]>('/api/stories', { query: { epicId } })
const { data: allTasks } = await useFetch<Task[]>('/api/tasks')
const storyCount = computed(() => (stories.value ?? []).length)
const taskCounts = computed(() => taskCountsByStory(allTasks.value ?? []))
const storyTaskCount = (storyId: string) => taskCounts.value[storyId] ?? 0

const form = reactive({ title: '', description: '' })

const editingDescription = ref(false)
const descriptionDraft = ref('')
const descriptionError = ref('')
const overLimit = computed(() => descriptionDraft.value.length > DESCRIPTION_MAX_LENGTH)

const editingTitle = ref(false)
const titleDraft = ref('')
const titleError = ref('')

function editTitle() {
  titleDraft.value = epic.value?.title ?? ''
  titleError.value = ''
  editingTitle.value = true
}

function cancelTitleEdit() {
  editingTitle.value = false
  titleDraft.value = ''
  titleError.value = ''
}

async function saveTitle() {
  const title = titleDraft.value.trim()
  if (!title) {
    titleError.value = 'Title is required'
    return
  }
  titleError.value = ''
  try {
    await $fetch(`/api/epics/${epicId}`, {
      method: 'PUT',
      body: { title },
    })
    editingTitle.value = false
    await refreshEpic()
  }
  catch (err: any) {
    titleError.value = err?.data?.statusMessage ?? err?.message ?? 'Failed to save the title'
  }
}

function editDescription() {
  descriptionDraft.value = epic.value?.description ?? ''
  descriptionError.value = ''
  editingDescription.value = true
}

function cancelDescriptionEdit() {
  editingDescription.value = false
  descriptionDraft.value = ''
  descriptionError.value = ''
}

async function saveDescription() {
  const problem = validateDescription(descriptionDraft.value)
  if (problem) {
    descriptionError.value = problem
    return
  }
  descriptionError.value = ''
  try {
    await $fetch(`/api/epics/${epicId}`, {
      method: 'PUT',
      body: { description: descriptionDraft.value.trim() },
    })
    editingDescription.value = false
    await refreshEpic()
  }
  catch (err: any) {
    descriptionError.value = err?.data?.statusMessage ?? err?.message ?? 'Failed to save the description'
  }
}

const { setAiContext, clearAiContext } = useAiContext()
const aiContextData = {
  kind: 'epic' as const,
  getEntity: () => epic.value as Record<string, any> | null,
  getChildren: () => (stories.value ?? []) as Record<string, any>[],
  forms: { story: form },
  refresh: async () => {
    await Promise.all([refreshEpic(), refresh()])
  },
}
setAiContext(aiContextData)
onUnmounted(() => clearAiContext(aiContextData))

async function addStory() {
  if (!form.title.trim()) return
  await $fetch('/api/stories', { method: 'POST', body: { ...form, title: form.title.trim(), epicId } })
  Object.assign(form, { title: '', description: '' })
  await refresh()
}

async function removeStory(id: string) {
  if (!confirm('Delete this story and its tasks?')) return
  await $fetch(`/api/stories/${id}`, { method: 'DELETE' })
  await refresh()
}
</script>

<template>
  <div v-if="epic">
    <div class="breadcrumb">
      <NuxtLink to="/">Products</NuxtLink>
      <template v-if="product">
        <span class="sep">/</span>
        <NuxtLink :to="`/products/${product.id}`">{{ product.name }}</NuxtLink>
      </template>
      <span class="sep">/</span>
      <span>{{ epic.title }}</span>
    </div>

    <div class="page-header">
      <form v-if="editingTitle" class="title-edit" @submit.prevent="saveTitle">
        <input v-model="titleDraft" aria-label="Epic title" @keydown.esc="cancelTitleEdit">
        <button type="submit">Save</button>
        <button type="button" class="secondary" @click="cancelTitleEdit">Cancel</button>
        <span v-if="titleError" class="error-message" role="alert">{{ titleError }}</span>
      </form>
      <template v-else>
        <h1 class="title-editable" title="Click to edit the title" @click="editTitle">{{ epic.title }}</h1>
        <button type="button" class="secondary" @click="editTitle">Edit title</button>
      </template>
      <span class="badge status--backlog" :title="`User Stories in this epic: ${storyCount}`">
        {{ storyCount }} {{ storyCount === 1 ? 'story' : 'stories' }}
      </span>
      <StatusSelect :status="epic.status" collection="epics" :id="epic.id" @updated="refreshEpic" />
    </div>
    <div class="card column-stack">
      <template v-if="!editingDescription">
        <p class="muted" data-testid="epic-description">{{ epic.description || 'No description yet.' }}</p>
        <div class="section-actions">
          <button type="button" class="secondary" data-testid="edit-description" @click="editDescription">
            Edit description
          </button>
        </div>
      </template>
      <form v-else class="form-stack" @submit.prevent="saveDescription">
        <label :class="{ 'field-error': overLimit }">
          Description
          <textarea v-model="descriptionDraft" data-testid="description-input" rows="10" />
        </label>
        <span :class="overLimit ? 'field-message' : 'muted'" data-testid="description-count">
          {{ descriptionDraft.length }} / {{ DESCRIPTION_MAX_LENGTH }} characters
        </span>
        <p v-if="descriptionError" class="error-message" role="alert" data-testid="description-error">
          {{ descriptionError }}
        </p>
        <div class="section-actions">
          <button type="submit" data-testid="save-description">Save description</button>
          <button type="button" class="secondary" data-testid="cancel-description" @click="cancelDescriptionEdit">
            Cancel
          </button>
        </div>
      </form>
    </div>

    <h2>Stories</h2>
    <form class="card form-stack" @submit.prevent="addStory">
      <label>
        Title
        <input v-model="form.title" placeholder="Story title" required>
      </label>
      <label>
        Description
        <textarea v-model="form.description" placeholder="Short description" />
      </label>
      <div class="section-actions">
        <button type="submit">Add story</button>
      </div>
    </form>
    <ul v-if="stories?.length" class="item-list">
      <li v-for="story in stories" :key="story.id" class="card row">
        <NuxtLink :to="`/stories/${story.id}`" class="grow column-stack">
          <strong>{{ story.title }}</strong>
          <span v-if="story.description" class="muted">{{ story.description }}</span>
        </NuxtLink>
        <span class="badge status--backlog" :title="`Tasks in this story: ${storyTaskCount(story.id)}`">
          {{ storyTaskCount(story.id) }} {{ storyTaskCount(story.id) === 1 ? 'task' : 'tasks' }}
        </span>
        <StatusSelect :status="story.status" collection="stories" :id="story.id" @updated="refresh" />
        <button class="danger" title="Delete story" @click="removeStory(story.id)">Delete</button>
      </li>
    </ul>
    <p v-else class="muted">No stories yet.</p>

    <h2>Comments</h2>
    <CommentsSection entity-type="epic" :entity-id="epicId" />
  </div>
  <div v-else>
    <h1>Epic not found</h1>
    <NuxtLink to="/">Back to products</NuxtLink>
  </div>
</template>
