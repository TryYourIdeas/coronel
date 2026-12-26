<script setup lang="ts">
import type { TraceRow } from '~~/shared/traces'

const { data: traces, error, refresh } = await useFetch<TraceRow[]>('/api/traces', {
  query: { limit: 100 },
})
</script>

<template>
  <div>
    <div class="page-header">
      <h1>Agent traces</h1>
      <button @click="refresh()">Refresh</button>
    </div>
    <p class="muted">
      Every agent run — event agent, subagents and the UI chat — stores its full
      message sequence for review. Newest first.
    </p>

    <p v-if="error" class="trace-error card">
      Trace storage is unavailable. Is the database in DATABASE_URL reachable?
    </p>

    <ul v-else-if="traces?.length" class="item-list">
      <li v-for="trace in traces" :key="trace.id" class="card row">
        <NuxtLink :to="`/traces/${trace.id}`" class="grow column-stack trace-row">
          <span class="row trace-row-meta">
            <span class="badge">{{ trace.agent }}</span>
            <span class="badge" :class="`trace-status--${trace.status}`">{{ trace.status }}</span>
            <span class="badge trace-tokens" title="Total tokens (input + output) across the run">{{ formatTokens(trace.total_tokens) }} tok</span>
            <span class="muted">{{ formatTimestamp(trace.created_at) }}</span>
          </span>
          <span>{{ truncate(trace.initial_message || '(no initial message)', 160) }}</span>
        </NuxtLink>
      </li>
    </ul>
    <p v-else class="muted">No traces yet. They appear here as soon as an agent runs.</p>
  </div>
</template>
