<script setup lang="ts">
const props = defineProps<{ status: string }>()
</script>

<template>
  <span class="badge" :class="`status--${props.status}`">{{ statusLabel(props.status) }}</span>
</template>
