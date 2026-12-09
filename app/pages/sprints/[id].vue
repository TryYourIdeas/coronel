<script setup lang="ts">
import type { Epic, Sprint, Story, Task } from '~~/shared/types'
import { SPRINT_DURATIONS, deriveEndDate, durationLabel, isValidSprintDate, sprintHasEnded } from '~~/shared/sprints'
import { taskCountsByStory } from '~~/shared/boards'
import type { SprintDuration } from '~~/shared/sprints'

const sprintId = useRoute().params.id as string

const { data: sprint, refresh: refreshSprint } = await useFetch<Sprint>(`/api/sprints/${sprintId}`)
const { data: allStories, refresh: refreshStories } = await useFetch<Story[]>('/api/stories')
const { data: allTasks } = await useFetch<Task[]>('/api/tasks')
const { data: epics } = await useFetch<Epic[]>('/api/epics')

const epicTitle = (epicId?: string) => epics.value?.find(epic => epic.id === epicId)?.title

const sprintStories = computed(() =>
  (allStories.value ?? []).filter(story => story.sprintId === sprintId),
)
const unassignedStories = computed(() =>
  (allStories.value ?? []).filter(story =>
    !story.sprintId && (allTasks.value ?? []).some(task => task.storyId === story.id),
  ),
)
const taskCounts = computed(() => taskCountsByStory(allTasks.value ?? []))
const storyTaskCount = (storyId: string) => taskCounts.value[storyId] ?? 0

const form = reactive({ goal: '', startDate: '', duration: 'one_week' as SprintDuration })
watchEffect(() => {
  if (sprint.value) {
    form.goal = sprint.value.goal
    form.startDate = sprint.value.startDate
    form.duration = sprint.value.duration
  }
})

const previewEnd = computed(() =>
  isValidSprintDate(form.startDate) ? deriveEndDate(form.startDate, form.duration) : null,
)

const today = new Date().toISOString().slice(0, 10)
const ended = computed(() => !!sprint.value && sprintHasEnded(sprint.value.endDate, today))

const error = ref('')

function errorMessage(err: any): string {
  return err?.data?.statusMessage ?? err?.message ?? 'Request failed'
}

async function saveSprint() {
  if (!form.goal.trim() || !isValidSprintDate(form.startDate)) return
  error.value = ''
  try {
    await $fetch(`/api/sprints/${sprintId}`, {
      method: 'PUT',
      body: { goal: form.goal.trim(), startDate: form.startDate, duration: form.duration },
    })
    await refreshSprint()
  }
  catch (err) {
    error.value = errorMessage(err)
  }
}

async function toggleActive() {
  if (!sprint.value) return
  error.value = ''
  try {
    await $fetch(`/api/sprints/${sprintId}`, { method: 'PUT', body: { active: !sprint.value.active } })
    await refreshSprint()
  }
  catch (err) {
    error.value = errorMessage(err)
  }
}

async function removeSprint() {
  if (!sprint.value) return
  if (!confirm(`Delete sprint "${sprint.value.goal}"? Assigned stories return to the backlog.`)) return
  await $fetch(`/api/sprints/${sprintId}`, { method: 'DELETE' })
  await navigateTo('/sprints')
}

const selectedStoryId = ref('')

async function addStory() {
  if (!selectedStoryId.value) return
  error.value = ''
  try {
    await $fetch(`/api/stories/${selectedStoryId.value}`, { method: 'PUT', body: { sprintId } })
    selectedStoryId.value = ''
    await refreshStories()
  }
  catch (err) {
    error.value = errorMessage(err)
  }
}

async function removeStory(storyId: string) {
  error.value = ''
  try {
    await $fetch(`/api/stories/${storyId}`, { method: 'PUT', body: { sprintId: null } })
    await refreshStories()
  }
  catch (err) {
    error.value = errorMessage(err)
  }
}
</script>

<template>
  <div v-if="sprint">
    <div class="breadcrumb">
      <NuxtLink to="/">Products</NuxtLink>
      <span class="sep">/</span>
      <NuxtLink to="/sprints">Sprints</NuxtLink>
      <span class="sep">/</span>
      <span>{{ sprint.goal }}</span>
    </div>

    <div class="page-header">
      <h1>{{ sprint.goal }}</h1>
      <span v-if="sprint.active" class="badge status--in_progress">Active</span>
      <span v-if="ended" class="badge status--backlog">Ended</span>
      <button class="secondary" @click="toggleActive">
        {{ sprint.active ? 'Deactivate' : 'Activate' }}
      </button>
      <button class="danger" @click="removeSprint">Delete</button>
    </div>

    <p v-if="error" class="error-message" role="alert">{{ error }}</p>

    <h2>Details</h2>
    <form class="card form-grid" @submit.prevent="saveSprint">
      <label>
        Goal
        <input v-model="form.goal" required>
      </label>
      <label>
        Start date
        <input v-model="form.startDate" type="date" required>
      </label>
      <label>
        Duration
        <select v-model="form.duration">
          <option v-for="duration in SPRINT_DURATIONS" :key="duration" :value="duration">
            {{ durationLabel(duration) }}
          </option>
        </select>
      </label>
      <div class="id-item">
        <span class="muted">End date (derived)</span>
        <div><strong>{{ previewEnd ?? '—' }}</strong></div>
      </div>
      <div class="section-actions">
        <button type="submit">Save sprint</button>
      </div>
    </form>

    <h2>Stories in this sprint</h2>
    <p v-if="ended" class="muted">This sprint ended on {{ sprint.endDate }}; stories can no longer be added.</p>
    <form v-else class="card form-grid" @submit.prevent="addStory">
      <label>
        Add unassigned story with tasks
        <select v-model="selectedStoryId">
          <option value="" disabled>— Select a story —</option>
          <option v-for="story in unassignedStories" :key="story.id" :value="story.id">
            {{ story.title }}{{ epicTitle(story.epicId) ? ` (${epicTitle(story.epicId)})` : '' }}
          </option>
        </select>
      </label>
      <div class="section-actions">
        <button type="submit" :disabled="!selectedStoryId">Add to sprint</button>
      </div>
    </form>
    <ul v-if="sprintStories.length" class="item-list">
      <li v-for="story in sprintStories" :key="story.id" class="card row">
        <NuxtLink :to="`/stories/${story.id}`" class="grow column-stack">
          <strong>{{ story.title }}</strong>
          <span v-if="epicTitle(story.epicId)" class="muted">Epic: {{ epicTitle(story.epicId) }}</span>
        </NuxtLink>
        <span class="badge status--backlog" :title="`Tasks in this story: ${storyTaskCount(story.id)}`">
          {{ storyTaskCount(story.id) }} {{ storyTaskCount(story.id) === 1 ? 'task' : 'tasks' }}
        </span>
        <button class="secondary" @click="removeStory(story.id)">Remove from sprint</button>
      </li>
    </ul>
    <p v-else class="muted">No stories in this sprint yet.</p>
  </div>
  <div v-else>
    <h1>Sprint not found</h1>
    <NuxtLink to="/sprints">Back to sprints</NuxtLink>
  </div>
</template>
