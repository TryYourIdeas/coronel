<script setup lang="ts">
import type { BoardStory, ProductBoard, Sprint, Status } from '~~/shared/types'

const productId = useRoute().params.id as string

const { data: board, refresh } = await useFetch<ProductBoard>(`/api/boards/${productId}`)
const { data: sprints } = await useFetch<Sprint[]>('/api/sprints')

// '' = all stories, 'unscheduled' = no sprint, otherwise a sprint id.
const sprintFilter = ref('')

const visibleStories = computed(() => {
  const stories = board.value?.stories ?? []
  if (sprintFilter.value === '') return stories
  if (sprintFilter.value === 'unscheduled') return stories.filter(story => !story.sprintId)
  return stories.filter(story => story.sprintId === sprintFilter.value)
})

const columns = computed(() =>
  STATUSES.map(status => ({
    ...status,
    stories: visibleStories.value.filter(story => story.status === status.value),
  })),
)

const dragStoryId = ref<string | null>(null)
const dragOverColumn = ref<Status | null>(null)

function shortId(id: string): string {
  return id.slice(0, 8)
}

function progressPercent(story: BoardStory): number {
  if (!story.taskTotal) return 0
  return Math.round((story.taskDone / story.taskTotal) * 100)
}

function onDragStart(story: BoardStory, event: DragEvent) {
  dragStoryId.value = story.id
  event.dataTransfer!.effectAllowed = 'move'
  event.dataTransfer!.setData('text/plain', story.id)
}

function onDragEnd() {
  dragStoryId.value = null
  dragOverColumn.value = null
}

function onDragOver(status: Status, event: DragEvent) {
  event.preventDefault()
  event.dataTransfer!.dropEffect = 'move'
  dragOverColumn.value = status
}

async function onDrop(status: Status, event: DragEvent) {
  event.preventDefault()
  const storyId = event.dataTransfer?.getData('text/plain') || dragStoryId.value
  onDragEnd()
  if (!storyId) return
  const story = board.value?.stories.find(s => s.id === storyId)
  if (!story || story.status === status) return
  await $fetch(`/api/stories/${storyId}`, { method: 'PUT', body: { status } })
  await refresh()
}

function openStory(story: BoardStory) {
  navigateTo(`/stories/${story.id}`)
}
</script>

<template>
  <div v-if="board">
    <div class="breadcrumb">
      <NuxtLink to="/">Products</NuxtLink>
      <span class="sep">/</span>
      <NuxtLink :to="`/products/${productId}`">{{ board.product.name }}</NuxtLink>
      <span class="sep">/</span>
      <span>Board</span>
    </div>

    <div class="page-header">
      <h1>Story board</h1>
      <label class="sprint-filter">
        <span class="muted">Sprint</span>
        <select v-model="sprintFilter">
          <option value="">All stories</option>
          <option v-for="sprint in sprints ?? []" :key="sprint.id" :value="sprint.id">
            {{ sprint.goal }} ({{ sprint.startDate }} → {{ sprint.endDate }}){{ sprint.active ? ' · ACTIVE' : '' }}
          </option>
          <option value="unscheduled">Unscheduled</option>
        </select>
      </label>
      <NuxtLink :to="`/products/${productId}`" class="button-link secondary">Back to product</NuxtLink>
    </div>

    <div class="board">
      <div
        v-for="column in columns"
        :key="column.value"
        class="board-column"
        :class="{ 'board-column--over': dragOverColumn === column.value }"
        @dragover="onDragOver(column.value, $event)"
        @dragleave="dragOverColumn === column.value && (dragOverColumn = null)"
        @drop="onDrop(column.value, $event)"
      >
        <div class="board-column-header">
          <span class="badge" :class="`status--${column.value}`">{{ column.label }}</span>
          <span class="muted board-count">{{ column.stories.length }}</span>
        </div>
        <div class="board-column-body">
          <div
            v-for="story in column.stories"
            :key="story.id"
            class="kanban-card"
            :class="{ 'kanban-card--dragging': dragStoryId === story.id }"
            draggable="true"
            role="button"
            tabindex="0"
            @dragstart="onDragStart(story, $event)"
            @dragend="onDragEnd"
            @click="openStory(story)"
            @keydown.enter="openStory(story)"
          >
            <div class="kanban-card-header">
              <NuxtLink
                :to="`/epics/${story.epicId}`"
                class="ep-tag"
                :title="`Epic: ${story.epicTitle} (${story.epicId})`"
                @click.stop
              >EP: {{ shortId(story.epicId) }}</NuxtLink>
            </div>
            <div class="kanban-card-title">{{ story.title }}</div>
            <div class="kanban-card-id" :title="story.id">#{{ shortId(story.id) }}</div>
            <div class="kanban-card-footer">
              <div class="progress-bar" role="progressbar" :aria-valuenow="progressPercent(story)" aria-valuemin="0" aria-valuemax="100">
                <div class="progress-fill" :style="{ width: `${progressPercent(story)}%` }" />
              </div>
              <span class="muted progress-label" :title="`${story.taskDone} of ${story.taskTotal} task(s) done or cancelled`">
                {{ progressPercent(story) }}%<template v-if="story.taskTotal"> ({{ story.taskDone }}/{{ story.taskTotal }})</template>
              </span>
            </div>
          </div>
          <p v-if="!column.stories.length" class="muted board-empty">No stories</p>
        </div>
      </div>
    </div>
  </div>
  <div v-else>
    <h1>Board not found</h1>
    <NuxtLink to="/">Back to products</NuxtLink>
  </div>
</template>
