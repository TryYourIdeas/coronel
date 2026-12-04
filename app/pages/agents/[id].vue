<script setup lang="ts">
const route = useRoute()
const agentId = String(route.params.id ?? '')
</script>

<template>
  <AgentForm mode="edit" :agent-id="agentId" />
</template>
