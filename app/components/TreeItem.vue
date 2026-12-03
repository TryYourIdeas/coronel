<script setup lang="ts">
import type { Epic, Product, Status, Story, Task } from '~~/shared/types'

type NodeType = 'root' | 'product' | 'epic' | 'story' | 'task'

interface ChildNode {
  type: NodeType
  id?: string
  title: string
  status?: Status
}

const props = defineProps<{
  type: NodeType
  id?: string
  title: string
  status?: Status
  startOpen?: boolean
}>()

const expanded = ref(false)
const loading = ref(false)
const children = ref<ChildNode[] | null>(null)

const hasChildren = computed(() => props.type !== 'task')

const ROUTES: Partial<Record<NodeType, string>> = {
  product: '/products',
  epic: '/epics',
  story: '/stories',
}

const TYPE_LABELS: Record<NodeType, string> = {
  root: '',
  product: 'Product',
  epic: 'Epic',
  story: 'Story',
  task: 'Task',
}

async function fetchChildren(): Promise<ChildNode[]> {
  switch (props.type) {
    case 'root': {
      const products = await $fetch<Product[]>('/api/products')
      return products.map(p => ({ type: 'product', id: p.id, title: p.name }))
    }
    case 'product': {
      const epics = await $fetch<Epic[]>('/api/epics', { query: { productId: props.id } })
      return epics.map(e => ({ type: 'epic', id: e.id, title: e.title, status: e.status }))
    }
    case 'epic': {
      const stories = await $fetch<Story[]>('/api/stories', { query: { epicId: props.id } })
      return stories.map(s => ({ type: 'story', id: s.id, title: s.title, status: s.status }))
    }
    case 'story': {
      const tasks = await $fetch<Task[]>('/api/tasks', { query: { storyId: props.id } })
      return tasks.map(t => ({ type: 'task', id: t.id, title: t.title, status: t.status }))
    }
    default:
      return []
  }
}

async function toggle() {
  expanded.value = !expanded.value
  if (expanded.value) {
    loading.value = true
    try {
      children.value = await fetchChildren()
    }
    finally {
      loading.value = false
    }
  }
}

onMounted(() => {
  if (props.startOpen) toggle()
})
</script>

<template>
  <div class="tree-node">
    <div class="tree-row">
      <button
        v-if="hasChildren"
        type="button"
        class="tree-caret"
        :class="{ open: expanded }"
        :aria-label="expanded ? 'Collapse' : 'Expand'"
        @click="toggle"
      >&#9656;</button>
      <span v-else class="tree-caret tree-caret--leaf" />
      <NuxtLink
        v-if="id && ROUTES[type]"
        :to="`${ROUTES[type]}/${id}`"
        class="tree-title"
      >{{ title }}</NuxtLink>
      <span v-else class="tree-title">{{ title }}</span>
      <span v-if="TYPE_LABELS[type]" class="tree-type">{{ TYPE_LABELS[type] }}</span>
      <StatusBadge v-if="status" :status="status" />
    </div>
    <div v-if="expanded" class="tree-children">
      <p v-if="loading" class="muted tree-hint">Loading…</p>
      <template v-else-if="children?.length">
        <TreeItem
          v-for="child in children"
          :key="`${child.type}-${child.id}`"
          :type="child.type"
          :id="child.id"
          :title="child.title"
          :status="child.status"
        />
      </template>
      <p v-else class="muted tree-hint">Nothing here yet</p>
    </div>
  </div>
</template>
