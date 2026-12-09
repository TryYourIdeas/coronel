<script setup lang="ts">
import type { Application, AppModule, Product } from '~~/shared/types'
import { validateRepositoryUrl } from '~~/shared/validation'

const applicationId = useRoute().params.id as string

const { data: application, refresh: refreshApplication } = await useFetch<Application>(`/api/applications/${applicationId}`)
const { data: product } = await useAsyncData(
  `application-product-${applicationId}`,
  () => (application.value?.productId ? $fetch<Product>(`/api/products/${application.value.productId}`) : null),
  { watch: [application] },
)
const { data: modules, refresh } = await useFetch<AppModule[]>('/api/modules', { query: { applicationId } })

const form = reactive({ name: '', description: '' })

const repositoryForm = reactive({ repositoryUrl: '' })
const repositoryError = ref('')
watchEffect(() => {
  if (application.value) {
    repositoryForm.repositoryUrl = application.value.repositoryUrl ?? ''
  }
})

async function saveRepository() {
  const url = repositoryForm.repositoryUrl.trim()
  const problem = validateRepositoryUrl(url)
  if (problem) {
    repositoryError.value = problem
    return
  }
  repositoryError.value = ''
  try {
    await $fetch(`/api/applications/${applicationId}`, {
      method: 'PUT',
      body: { repositoryUrl: url },
    })
    await refreshApplication()
  }
  catch (err: any) {
    repositoryError.value = err?.data?.statusMessage ?? err?.message ?? 'Failed to save the repository URL'
  }
}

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

    <h2>Repository</h2>
    <form class="card form-grid" @submit.prevent="saveRepository">
      <label>
        GitHub repository URL
        <input v-model="repositoryForm.repositoryUrl" placeholder="https://github.com/owner/repository">
      </label>
      <div class="section-actions">
        <button type="submit">Save repository URL</button>
        <a
          v-if="application.repositoryUrl"
          :href="application.repositoryUrl"
          target="_blank"
          rel="noopener"
          class="button-link secondary"
        >Open repository</a>
      </div>
      <p v-if="repositoryError" class="error-message" role="alert">{{ repositoryError }}</p>
    </form>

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
