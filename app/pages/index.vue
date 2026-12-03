<script setup lang="ts">
import type { Product } from '~~/shared/types'

const { data: products, refresh } = await useFetch<Product[]>('/api/products')

const form = reactive({ name: '', description: '' })

async function createProduct() {
  if (!form.name.trim()) return
  await $fetch('/api/products', {
    method: 'POST',
    body: { name: form.name.trim(), description: form.description.trim() },
  })
  Object.assign(form, { name: '', description: '' })
  await refresh()
}

async function removeProduct(product: Product) {
  if (!confirm(`Delete product "${product.name}" and all of its data?`)) return
  await $fetch(`/api/products/${product.id}`, { method: 'DELETE' })
  await refresh()
}
</script>

<template>
  <div>
    <h1>Products</h1>

    <form class="card" @submit.prevent="createProduct">
      <div class="form-grid">
        <label>
          Name
          <input v-model="form.name" placeholder="Product name" required>
        </label>
        <label>
          Description
          <input v-model="form.description" placeholder="Short description">
        </label>
        <button type="submit">Add product</button>
      </div>
    </form>

    <ul v-if="products?.length" class="item-list">
      <li v-for="product in products" :key="product.id" class="card row">
        <NuxtLink :to="`/products/${product.id}`" class="grow column-stack">
          <strong>{{ product.name }}</strong>
          <span v-if="product.description" class="muted">{{ product.description }}</span>
        </NuxtLink>
        <button class="danger" title="Delete product" @click="removeProduct(product)">Delete</button>
      </li>
    </ul>
    <p v-else class="muted">No products yet. Create your first one above.</p>
  </div>
</template>
