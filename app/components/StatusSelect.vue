<script setup lang="ts">
import type { Status } from '~~/shared/types'

const props = defineProps<{
  status: Status
  collection: string
  id: string
}>()

const emit = defineEmits<{ updated: [] }>()
const saving = ref(false)

async function onChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  saving.value = true
  try {
    await $fetch(`/api/${props.collection}/${props.id}`, { method: 'PUT', body: { status: value } })
    emit('updated')
  }
  finally {
    saving.value = false
  }
}
</script>

<template>
  <select
    class="status-select"
    :class="`status--${props.status}`"
    :value="props.status"
    :disabled="saving"
    title="Change status"
    @change="onChange"
  >
    <option v-for="s in STATUSES" :key="s.value" :value="s.value">
      {{ s.label }}
    </option>
  </select>
</template>
