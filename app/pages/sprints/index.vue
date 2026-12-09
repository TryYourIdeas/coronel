<script setup lang="ts">
import type { BoardStory, Sprint } from '~~/shared/types'
import type { PlanningColumn } from '~~/shared/boards'
import { SPRINT_DURATIONS, deriveEndDate, durationLabel, isValidSprintDate, sprintDateRange } from '~~/shared/sprints'
import type { SprintDuration } from '~~/shared/sprints'

const { data: sprints, refresh } = await useFetch<Sprint[]>('/api/sprints')
const { data: planningBoard, refresh: refreshPlanningBoard } = await useFetch<{ columns: PlanningColumn[] }>('/api/planning-board')

const sorted = computed(() =>
  [...(sprints.value ?? [])].sort((a, b) => b.startDate.localeCompare(a.startDate)),
)

const form = reactive({ goal: '', startDate: '', duration: 'one_week' as SprintDuration })

const previewEnd = computed(() =>
  isValidSprintDate(form.startDate) ? deriveEndDate(form.startDate, form.duration) : null,
)

const error = ref('')

function errorMessage(err: any): string {
  return err?.data?.statusMessage ?? err?.message ?? 'Request failed'
}

async function addSprint() {
  if (!form.goal.trim() || !isValidSprintDate(form.startDate)) return
  error.value = ''
  try {
    await $fetch('/api/sprints', {
      method: 'POST',
      body: { goal: form.goal.trim(), startDate: form.startDate, duration: form.duration },
    })
    Object.assign(form, { goal: '', startDate: '', duration: 'one_week' })
    await refresh()
    await refreshPlanningBoard()
  }
  catch (err) {
    error.value = errorMessage(err)
  }
}

async function toggleActive(sprint: Sprint) {
  error.value = ''
  try {
    await $fetch(`/api/sprints/${sprint.id}`, { method: 'PUT', body: { active: !sprint.active } })
    await refresh()
  }
  catch (err) {
    error.value = errorMessage(err)
  }
}

async function removeSprint(sprint: Sprint) {
  if (!confirm(`Delete sprint "${sprint.goal}"? Assigned stories return to the backlog.`)) return
  await $fetch(`/api/sprints/${sprint.id}`, { method: 'DELETE' })
  await refresh()
  await refreshPlanningBoard()
}

const dragStoryId = ref<string | null>(null)
const dragOverColumn = ref<string | null>(null)

function onDragStart(story: BoardStory, event: DragEvent) {
  dragStoryId.value = story.id
  event.dataTransfer!.effectAllowed = 'move'
  event.dataTransfer!.setData('text/plain', story.id)
}

function onDragEnd() {
  dragStoryId.value = null
  dragOverColumn.value = null
}

function onDragOver(columnId: string, event: DragEvent) {
  event.preventDefault()
  event.dataTransfer!.dropEffect = 'move'
  dragOverColumn.value = columnId
}

async function onDropOnSprint(column: PlanningColumn, event: DragEvent) {
  event.preventDefault()
  const storyId = event.dataTransfer?.getData('text/plain') || dragStoryId.value
  onDragEnd()
  if (!storyId || column.kind !== 'sprint') return
  error.value = ''
  try {
    await $fetch(`/api/stories/${storyId}`, { method: 'PUT', body: { sprintId: column.id } })
    await refreshPlanningBoard()
  }
  catch (err) {
    error.value = errorMessage(err)
  }
}

function openStory(story: BoardStory) {
  navigateTo(`/stories/${story.id}`)
}
</script>

<template>
  <div>
    <div class="breadcrumb">
      <NuxtLink to="/">Products</NuxtLink>
      <span class="sep">/</span>
      <span>Sprints</span>
    </div>

    <div class="page-header">
      <h1>Sprints</h1>
    </div>

    <p v-if="error" class="error-message" role="alert">{{ error }}</p>

    <h2>Planning board</h2>
    <p class="muted">Drag stories that have at least one task from the backlog onto a sprint to assign them. The active sprint and every sprint that has not finished yet are shown.</p>
    <div class="board">
      <div
        v-for="column in planningBoard?.columns ?? []"
        :key="column.id"
        class="board-column"
        :class="{ 'board-column--over': dragOverColumn === column.id }"
        @dragover="onDragOver(column.id, $event)"
        @dragleave="dragOverColumn === column.id && (dragOverColumn = null)"
        @drop="onDropOnSprint(column, $event)"
      >
        <div class="board-column-header">
          <span v-if="column.kind === 'backlog'" class="badge status--backlog">{{ column.label }}</span>
          <div v-else class="board-column-heading">
            <span class="badge status--todo">{{ column.label }}</span>
            <span v-if="column.sprint" class="board-column-dates">
              {{ sprintDateRange(column.sprint.startDate, column.sprint.endDate) }}
            </span>
          </div>
          <span class="muted board-count">{{ column.stories.length }}</span>
        </div>
        <div class="board-column-body">
          <StoryBoardCard
            v-for="story in column.stories"
            :key="story.id"
            :story="story"
            :class="{ 'kanban-card--dragging': dragStoryId === story.id }"
            :draggable="column.kind === 'backlog' && story.taskTotal > 0"
            :title="column.kind === 'backlog' && !story.taskTotal ? 'Add at least one task before planning this story' : undefined"
            @dragstart="onDragStart(story, $event)"
            @dragend="onDragEnd"
            @open="openStory"
          />
          <p v-if="!column.stories.length" class="muted board-empty">No stories</p>
        </div>
      </div>
    </div>

    <h2>New sprint</h2>
    <form class="card form-grid" @submit.prevent="addSprint">
      <label>
        Goal
        <input v-model="form.goal" placeholder="What this sprint should achieve" required>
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
        <button type="submit">Create sprint</button>
      </div>
    </form>

    <h2>All sprints</h2>
    <ul v-if="sorted.length" class="item-list">
      <li v-for="sprint in sorted" :key="sprint.id" class="card row">
        <NuxtLink :to="`/sprints/${sprint.id}`" class="grow column-stack">
          <strong>{{ sprint.goal }}</strong>
          <span class="muted">
            {{ sprintDateRange(sprint.startDate, sprint.endDate) }} · {{ durationLabel(sprint.duration) }}
          </span>
        </NuxtLink>
        <span v-if="sprint.active" class="badge status--in_progress">Active</span>
        <button class="secondary" @click="toggleActive(sprint)">
          {{ sprint.active ? 'Deactivate' : 'Activate' }}
        </button>
        <button class="danger" title="Delete sprint" @click="removeSprint(sprint)">Delete</button>
      </li>
    </ul>
    <p v-else class="muted">No sprints yet.</p>
  </div>
</template>
