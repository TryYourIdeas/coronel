<script setup lang="ts">
import type { TraceMessageRow, TraceRow } from '~~/shared/traces'

const route = useRoute()
const { data, error, refresh } = await useFetch<{ trace: TraceRow, messages: TraceMessageRow[] }>(
  `/api/traces/${route.params.id}`,
)
</script>

<template>
  <div v-if="data">
    <NuxtLink to="/traces" class="muted">&larr; All traces</NuxtLink>
    <div class="page-header">
      <h1>{{ data.trace.agent }}</h1>
      <button @click="refresh()">Refresh</button>
    </div>
    <p class="muted trace-meta">
      <span class="badge" :class="`trace-status--${data.trace.status}`">{{ data.trace.status }}</span>
      <span>{{ formatTimestamp(data.trace.created_at) }}</span>
      <span v-if="data.trace.finished_at">&rarr; {{ formatTimestamp(data.trace.finished_at) }}</span>
      <span v-if="data.trace.label">&middot; {{ data.trace.label }}</span>
    </p>
    <p class="muted trace-usage" data-testid="trace-usage">{{ formatUsage(data.trace) }}</p>

    <ol class="trace-messages">
      <li
        v-for="message in data.messages"
        :key="message.seq"
        class="card trace-msg"
        :class="kindMeta(message.kind).className"
      >
        <div class="row trace-msg-head">
          <span class="badge">{{ kindMeta(message.kind).label }}</span>
          <span class="muted">#{{ message.seq }} &middot; {{ message.role }} &middot; {{ formatTimestamp(message.created_at) }}</span>
          <span v-if="message.usage" class="badge trace-tokens" title="Token usage of the model call that produced this message">
            {{ formatTokens(message.usage.input_tokens) }} in / {{ formatTokens(message.usage.output_tokens) }} out
          </span>
        </div>
        <pre v-if="message.content" class="trace-content" :class="{ 'trace-reasoning': message.kind === 'reasoning' }">{{ message.content }}</pre>
        <details v-if="formatPayload(message.payload)" class="trace-payload">
          <summary>payload</summary>
          <pre class="trace-content">{{ formatPayload(message.payload) }}</pre>
        </details>
      </li>
    </ol>
  </div>
  <p v-else-if="error" class="muted">Trace not found or the trace storage is unavailable.</p>
</template>
