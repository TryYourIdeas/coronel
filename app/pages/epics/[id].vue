<script setup lang="ts">
import type { Epic, Product, Story } from '~~/shared/types'

const epicId = useRoute().params.id as string

const { data: epic, refresh: refreshEpic } = await useFetch<Epic>(`/api/epics/${epicId}`)
const { data: product } = await useAsyncData(
  `epic-product-${epicId}`,
  () => (epic.value?.productId ? $fetch<Product>(`/api/products/${epic.value.productId}`) : null),
  { watch: [epic] },
)
const { data: stories, refresh } = await useFetch<Story[]>('/api/stories', { query: { epicId } })

const form = reactive({ title: '', description: '' })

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
      <h1>{{ epic.title }}</h1>
      <StatusSelect :status="epic.status" collection="epics" :id="epic.id" @updated="refreshEpic" />
    </div>
    <p v-if="epic.description" class="muted">{{ epic.description }}</p>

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
