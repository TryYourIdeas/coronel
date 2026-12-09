<script setup lang="ts">
import type { Application, DocumentRecord, Epic, Product, Story } from '~~/shared/types'
import { storyCountsByEpic } from '~~/shared/boards'

const productId = useRoute().params.id as string

const { data: product } = await useFetch<Product>(`/api/products/${productId}`)
const { data: documents, refresh: refreshDocuments } = await useFetch<DocumentRecord[]>('/api/documents', { query: { productId } })
const { data: applications, refresh: refreshApplications } = await useFetch<Application[]>('/api/applications', { query: { productId } })
const { data: epics, refresh: refreshEpics } = await useFetch<Epic[]>('/api/epics', { query: { productId } })
const { data: stories } = await useFetch<Story[]>('/api/stories')

const storyCounts = computed(() => storyCountsByEpic(stories.value ?? []))
const epicStoryCount = (epicId: string) => storyCounts.value[epicId] ?? 0

const docForm = reactive({ name: '', type: 'specification', url: '' })
const appForm = reactive({ name: '', description: '' })
const epicForm = reactive({ title: '', description: '' })

const { setAiContext, clearAiContext } = useAiContext()
const aiContextData = {
  kind: 'product' as const,
  getEntity: () => product.value as Record<string, any> | null,
  getChildren: () => (epics.value ?? []) as Record<string, any>[],
  forms: { epic: epicForm },
  refresh: async () => {
    await Promise.all([refreshEpics(), refreshApplications(), refreshDocuments()])
  },
}
setAiContext(aiContextData)
onUnmounted(() => clearAiContext(aiContextData))

async function addDocument() {
  if (!docForm.name.trim()) return
  await $fetch('/api/documents', { method: 'POST', body: { ...docForm, name: docForm.name.trim(), productId } })
  Object.assign(docForm, { name: '', type: 'specification', url: '' })
  await refreshDocuments()
}

async function removeDocument(id: string) {
  if (!confirm('Delete this document?')) return
  await $fetch(`/api/documents/${id}`, { method: 'DELETE' })
  await refreshDocuments()
}

async function addApplication() {
  if (!appForm.name.trim()) return
  await $fetch('/api/applications', { method: 'POST', body: { ...appForm, name: appForm.name.trim(), productId } })
  Object.assign(appForm, { name: '', description: '' })
  await refreshApplications()
}

async function removeApplication(id: string) {
  if (!confirm('Delete this application and its modules/components?')) return
  await $fetch(`/api/applications/${id}`, { method: 'DELETE' })
  await refreshApplications()
}

async function addEpic() {
  if (!epicForm.title.trim()) return
  await $fetch('/api/epics', { method: 'POST', body: { ...epicForm, title: epicForm.title.trim(), productId } })
  Object.assign(epicForm, { title: '', description: '' })
  await refreshEpics()
}

async function removeEpic(id: string) {
  if (!confirm('Delete this epic and its stories/tasks?')) return
  await $fetch(`/api/epics/${id}`, { method: 'DELETE' })
  await refreshEpics()
}
</script>

<template>
  <div v-if="product">
    <div class="breadcrumb">
      <NuxtLink to="/">Products</NuxtLink>
      <span class="sep">/</span>
      <span>{{ product.name }}</span>
    </div>

    <div class="page-header">
      <h1>{{ product.name }}</h1>
      <NuxtLink :to="`/boards/${productId}`" class="button-link">Story board</NuxtLink>
    </div>
    <p v-if="product.description" class="muted">{{ product.description }}</p>

    <h2>Epics</h2>
    <form class="card form-stack" @submit.prevent="addEpic">
      <label>
        Title
        <input v-model="epicForm.title" placeholder="Epic title" required>
      </label>
      <label>
        Description
        <textarea v-model="epicForm.description" placeholder="What does this epic cover?" />
      </label>
      <div class="section-actions">
        <button type="submit">Add epic</button>
      </div>
    </form>
    <ul v-if="epics?.length" class="item-list">
      <li v-for="epic in epics" :key="epic.id" class="card row">
        <NuxtLink :to="`/epics/${epic.id}`" class="grow column-stack">
          <strong>{{ epic.title }}</strong>
          <span v-if="epic.description" class="muted">{{ epic.description }}</span>
        </NuxtLink>
        <span class="badge status--backlog" :title="`User Stories in this epic: ${epicStoryCount(epic.id)}`">
          {{ epicStoryCount(epic.id) }} {{ epicStoryCount(epic.id) === 1 ? 'story' : 'stories' }}
        </span>
        <StatusSelect :status="epic.status" collection="epics" :id="epic.id" @updated="refreshEpics" />
        <button class="danger" title="Delete epic" @click="removeEpic(epic.id)">Delete</button>
      </li>
    </ul>
    <p v-else class="muted">No epics yet.</p>

    <h2>Applications</h2>
    <form class="card" @submit.prevent="addApplication">
      <div class="form-grid">
        <label>
          Name
          <input v-model="appForm.name" placeholder="Application name" required>
        </label>
        <label>
          Description
          <input v-model="appForm.description" placeholder="Short description">
        </label>
        <button type="submit">Add application</button>
      </div>
    </form>
    <ul v-if="applications?.length" class="item-list">
      <li v-for="app in applications" :key="app.id" class="card row">
        <NuxtLink :to="`/applications/${app.id}`" class="grow column-stack">
          <strong>{{ app.name }}</strong>
          <span v-if="app.description" class="muted">{{ app.description }}</span>
        </NuxtLink>
        <a
          v-if="app.repositoryUrl"
          :href="app.repositoryUrl"
          target="_blank"
          rel="noopener"
          class="button-link secondary"
          title="Open the application repository"
        >Repo</a>
        <button class="danger" title="Delete application" @click="removeApplication(app.id)">Delete</button>
      </li>
    </ul>
    <p v-else class="muted">No applications yet.</p>

    <h2>Documents</h2>
    <form class="card" @submit.prevent="addDocument">
      <div class="form-grid">
        <label>
          Name
          <input v-model="docForm.name" placeholder="Document name" required>
        </label>
        <label>
          Type
          <select v-model="docForm.type">
            <option v-for="t in DOCUMENT_TYPES" :key="t.value" :value="t.value">{{ t.label }}</option>
          </select>
        </label>
        <label>
          URL
          <input v-model="docForm.url" type="url" placeholder="https://...">
        </label>
        <button type="submit">Add document</button>
      </div>
    </form>
    <table v-if="documents?.length" class="card table">
      <thead>
        <tr>
          <th>Name</th>
          <th>Type</th>
          <th>URL</th>
          <th />
        </tr>
      </thead>
      <tbody>
        <tr v-for="doc in documents" :key="doc.id">
          <td>{{ doc.name }}</td>
          <td><span class="badge status--todo">{{ documentTypeLabel(doc.type) }}</span></td>
          <td>
            <a v-if="doc.url" :href="doc.url" target="_blank" rel="noopener">Open</a>
            <span v-else class="muted">—</span>
          </td>
          <td class="section-actions">
            <button class="danger" title="Delete document" @click="removeDocument(doc.id)">Delete</button>
          </td>
        </tr>
      </tbody>
    </table>
    <p v-else class="muted">No documents yet.</p>
  </div>
  <div v-else>
    <h1>Product not found</h1>
    <NuxtLink to="/">Back to products</NuxtLink>
  </div>
</template>
