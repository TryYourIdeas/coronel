<script setup lang="ts">
import type { BoardStory } from '~~/shared/types'
import { progressPercent } from '~~/shared/boards'

defineProps<{ story: BoardStory }>()
defineEmits<{ open: [story: BoardStory] }>()

function shortId(id: string): string {
  return id.slice(0, 8)
}
</script>

<template>
  <div
    class="kanban-card"
    role="button"
    tabindex="0"
    @click="$emit('open', story)"
    @keydown.enter="$emit('open', story)"
  >
    <div class="kanban-card-header">
      <NuxtLink
        :to="`/epics/${story.epicId}`"
        class="ep-tag"
        :title="`Epic: ${story.epicTitle} (${story.epicId})`"
        @click.stop
      >EP: {{ shortId(story.epicId) }}</NuxtLink>
      <span class="badge status--backlog" :title="`Tasks in this story: ${story.taskTotal}`">
        {{ story.taskTotal }} {{ story.taskTotal === 1 ? 'task' : 'tasks' }}
      </span>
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
</template>
