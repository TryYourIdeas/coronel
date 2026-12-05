<script setup lang="ts">
import type { Epic, Product, Story, Task } from '~~/shared/types'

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

    <h2>Comments</h2>
    <CommentsSection entity-type="task" :entity-id="taskId" />
  </div>
  <div v-else>
    <h1>Task not found</h1>
    <NuxtLink to="/">Back to products</NuxtLink>
  </div>
</template>
