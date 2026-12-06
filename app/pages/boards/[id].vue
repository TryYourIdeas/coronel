<script setup lang="ts">
import type { BoardStory, ProductBoard, Sprint, Status } from '~~/shared/types'
import { BOARD_STATUSES, boardStories } from '~~/shared/boards'

const productId = useRoute().params.id as string

const { data: board, refresh } = await useFetch<ProductBoard>(`/api/boards/${productId}`)
const { data: sprints } = await useFetch<Sprint[]>('/api/sprints')

// '' = every sprint-assigned story, otherwise a sprint id. Unassigned
// stories are planned on the /sprints board, so they never appear here.
const sprintFilter = ref('')

const visibleStories = computed(() => {
  const stories = boardStories(board.value?.stories ?? [])
  if (sprintFilter.value === '') return stories
  return stories.filter(story => story.sprintId === sprintFilter.value)
})

const columns = computed(() =>
  BOARD_STATUSES.map(value => ({
    value,
    label: statusLabel(value),
    stories: visibleStories.value.filter(story => story.status === value),
  })),
)

const dragStoryId = ref<string | null>(null)
const dragOverColumn = ref<Status | null>(null)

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
          <option value="">All sprints</option>
          <option v-for="sprint in sprints ?? []" :key="sprint.id" :value="sprint.id">
            {{ sprint.goal }} ({{ sprint.startDate }} → {{ sprint.endDate }}){{ sprint.active ? ' · ACTIVE' : '' }}
          </option>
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
          <StoryBoardCard
            v-for="story in column.stories"
            :key="story.id"
            :story="story"
            :class="{ 'kanban-card--dragging': dragStoryId === story.id }"
            draggable="true"
            @dragstart="onDragStart(story, $event)"
            @dragend="onDragEnd"
            @open="openStory"
          />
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
