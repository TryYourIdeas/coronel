<script setup lang="ts">
import type { Application, AppModule, Product } from '~~/shared/types'

const applicationId = useRoute().params.id as string

const { data: application } = await useFetch<Application>(`/api/applications/${applicationId}`)
const { data: product } = await useAsyncData(
  `application-product-${applicationId}`,
  () => (application.value?.productId ? $fetch<Product>(`/api/products/${application.value.productId}`) : null),
  { watch: [application] },
)
const { data: modules, refresh } = await useFetch<AppModule[]>('/api/modules', { query: { applicationId } })

const form = reactive({ name: '', description: '' })

async function addModule() {
  if (!form.name.trim()) return
  await $fetch('/api/modules', { method: 'POST', body: { ...form, name: form.name.trim(), applicationId } })
  Object.assign(form, { name: '', description: '' })
  await refresh()
}

async function removeModule(id: string) {
  if (!confirm('Delete this module and its components?')) return
  await $fetch(`/api/modules/${id}`, { method: 'DELETE' })
  await refresh()
}
</script>

<template>
  <div v-if="application">
    <div class="breadcrumb">
      <NuxtLink to="/">Products</NuxtLink>
      <template v-if="product">
        <span class="sep">/</span>
        <NuxtLink :to="`/products/${product.id}`">{{ product.name }}</NuxtLink>
      </template>
      <span class="sep">/</span>
      <span>{{ application.name }}</span>
    </div>

    <div class="page-header">
      <h1>{{ application.name }}</h1>
      <span class="muted">Application</span>
    </div>
    <p v-if="application.description" class="muted">{{ application.description }}</p>

    <h2>Modules</h2>
    <form class="card" @submit.prevent="addModule">
      <div class="form-grid">
        <label>
          Name
          <input v-model="form.name" placeholder="Module name" required>
        </label>
        <label>
          Description
          <input v-model="form.description" placeholder="Short description">
        </label>
        <button type="submit">Add module</button>
      </div>
    </form>
    <ul v-if="modules?.length" class="item-list">
      <li v-for="mod in modules" :key="mod.id" class="card row">
        <NuxtLink :to="`/modules/${mod.id}`" class="grow column-stack">
          <strong>{{ mod.name }}</strong>
          <span v-if="mod.description" class="muted">{{ mod.description }}</span>
        </NuxtLink>
        <button class="danger" title="Delete module" @click="removeModule(mod.id)">Delete</button>
      </li>
    </ul>
    <p v-else class="muted">No modules yet.</p>
  </div>
  <div v-else>
    <h1>Application not found</h1>
    <NuxtLink to="/">Back to products</NuxtLink>
  </div>
</template>
