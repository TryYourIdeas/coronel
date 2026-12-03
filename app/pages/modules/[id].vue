<script setup lang="ts">
import type { Application, AppModule, ComponentRecord, Product } from '~~/shared/types'

const moduleId = useRoute().params.id as string

const { data: module } = await useFetch<AppModule>(`/api/modules/${moduleId}`)
const { data: application } = await useAsyncData(
  `module-application-${moduleId}`,
  () => (module.value?.applicationId ? $fetch<Application>(`/api/applications/${module.value.applicationId}`) : null),
  { watch: [module] },
)
const { data: product } = await useAsyncData(
  `module-product-${moduleId}`,
  () => (application.value?.productId ? $fetch<Product>(`/api/products/${application.value.productId}`) : null),
  { watch: [application] },
)
const { data: components, refresh } = await useFetch<ComponentRecord[]>('/api/components', { query: { moduleId } })

const form = reactive({ name: '', description: '' })

async function addComponent() {
  if (!form.name.trim()) return
  await $fetch('/api/components', { method: 'POST', body: { ...form, name: form.name.trim(), moduleId } })
  Object.assign(form, { name: '', description: '' })
  await refresh()
}

async function removeComponent(id: string) {
  if (!confirm('Delete this component?')) return
  await $fetch(`/api/components/${id}`, { method: 'DELETE' })
  await refresh()
}
</script>

<template>
  <div v-if="module">
    <div class="breadcrumb">
      <NuxtLink to="/">Products</NuxtLink>
      <template v-if="product">
        <span class="sep">/</span>
        <NuxtLink :to="`/products/${product.id}`">{{ product.name }}</NuxtLink>
      </template>
      <template v-if="application">
        <span class="sep">/</span>
        <NuxtLink :to="`/applications/${application.id}`">{{ application.name }}</NuxtLink>
      </template>
      <span class="sep">/</span>
      <span>{{ module.name }}</span>
    </div>

    <div class="page-header">
      <h1>{{ module.name }}</h1>
      <span class="muted">Module</span>
    </div>
    <p v-if="module.description" class="muted">{{ module.description }}</p>

    <h2>Components</h2>
    <form class="card" @submit.prevent="addComponent">
      <div class="form-grid">
        <label>
          Name
          <input v-model="form.name" placeholder="Component name" required>
        </label>
        <label>
          Description
          <input v-model="form.description" placeholder="Short description">
        </label>
        <button type="submit">Add component</button>
      </div>
    </form>
    <ul v-if="components?.length" class="item-list">
      <li v-for="component in components" :key="component.id" class="card row">
        <div class="grow column-stack">
          <strong>{{ component.name }}</strong>
          <span v-if="component.description" class="muted">{{ component.description }}</span>
        </div>
        <button class="danger" title="Delete component" @click="removeComponent(component.id)">Delete</button>
      </li>
    </ul>
    <p v-else class="muted">No components yet.</p>
  </div>
  <div v-else>
    <h1>Module not found</h1>
    <NuxtLink to="/">Back to products</NuxtLink>
  </div>
</template>
