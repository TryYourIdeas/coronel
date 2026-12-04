<script setup lang="ts">
interface AgentEntry {
  id: string
  name: string
  description: string
  version: string
  icon: string | null
  source: 'builtin' | 'afm'
}

const { data: agents, error, pending, refresh } = await useFetch<AgentEntry[]>('/api/agents')

const search = ref('')
const importError = ref('')
const importBusy = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)

const filtered = computed(() => {
  const query = search.value.trim().toLowerCase()
  if (!query) return agents.value ?? []
  return (agents.value ?? []).filter(a =>
    a.name.toLowerCase().includes(query) || (a.description || '').toLowerCase().includes(query))
})

function initials(name: string): string {
  return name
    .split(/[-_\s]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0]!.toUpperCase())
    .join('')
}

function slug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'agent'
}

async function exportAgent(agent: AgentEntry) {
  try {
    const detail = await $fetch<{ raw: string }>(`/api/agents/${agent.id}`)
    const blob = new Blob([detail.raw], { type: 'text/markdown' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${slug(agent.name)}.afm.md`
    link.click()
    URL.revokeObjectURL(url)
  }
  catch (err: any) {
    importError.value = err?.data?.statusMessage || `Could not export "${agent.name}".`
  }
}

function pickFile() {
  importError.value = ''
  fileInput.value?.click()
}

async function onFilePicked(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return // cancelled file picker: nothing changes
  importBusy.value = true
  importError.value = ''
  try {
    const raw = await file.text()
    await $fetch('/api/agents/import', { method: 'POST', body: { raw } })
    await refresh()
  }
  catch (err: any) {
    const data = err?.data?.data
    const fields = data?.fields ? ` (${Object.entries(data.fields).map(([k, v]) => `${k}: ${v}`).join('; ')})` : ''
    importError.value = (data?.form || err?.data?.statusMessage || 'Import failed.') + fields
  }
  finally {
    importBusy.value = false
  }
}
</script>

<template>
  <div>
    <div class="page-header">
      <h1>Agents</h1>
      <NuxtLink to="/agents/new" class="button-link">Add Agent</NuxtLink>
      <button :disabled="importBusy" @click="pickFile">
        {{ importBusy ? 'Importing…' : 'Import agent' }}
      </button>
      <button @click="refresh()">Refresh</button>
      <input ref="fileInput" type="file" accept=".md,.afm,text/markdown" hidden @change="onFilePicked">
    </div>
    <p class="muted">
      Every agent available in the system: the built-in actors and the subagent
      definitions (Agent-Flavored Markdown) the event agent can delegate to.
    </p>

    <p v-if="importError" class="card trace-error" data-testid="import-error">{{ importError }}</p>

    <div v-if="pending" class="agents-skeleton" aria-busy="true">
      <div v-for="n in 3" :key="n" class="card agent-skeleton-card">Loading agents…</div>
    </div>

    <div v-else-if="error" class="card trace-error column-stack agents-error">
      <span>Could not load the agents list.</span>
      <button @click="refresh()">Retry</button>
    </div>

    <template v-else>
      <input
        v-model="search"
        class="agents-search"
        type="search"
        placeholder="Search agents by name or description…"
        aria-label="Search agents"
      >

      <ul v-if="filtered.length" class="agents-grid">
        <li v-for="agent in filtered" :key="agent.id" class="card agent-card">
          <div class="row agent-card-head">
            <span class="agent-avatar" aria-hidden="true">
              <img v-if="agent.icon" :src="agent.icon" :alt="`${agent.name} icon`">
              <template v-else>{{ initials(agent.name) }}</template>
            </span>
            <span class="grow column-stack">
              <strong>{{ agent.name }}</strong>
              <span class="row agent-card-meta">
                <span class="badge">{{ agent.source === 'builtin' ? 'Built-in' : 'Subagent' }}</span>
                <span class="muted">v{{ agent.version }}</span>
              </span>
            </span>
          </div>
          <p v-if="agent.description" class="agent-description" :title="agent.description">
            {{ truncate(agent.description, 220) }}
          </p>
          <p v-else class="muted agent-description">No description provided.</p>
          <div v-if="agent.source === 'afm'" class="row agent-card-actions">
            <NuxtLink :to="`/agents/${agent.id}`" class="button-link small">Edit</NuxtLink>
            <button class="secondary small" @click="exportAgent(agent)">Export</button>
          </div>
          <div v-else class="agent-card-actions muted">Defined in code — not editable.</div>
        </li>
      </ul>

      <p v-else-if="search" class="muted">No agents match “{{ search }}”.</p>
      <p v-else class="muted">No agents are available yet. Add definitions under <code>agent/agents/</code>.</p>
    </template>
  </div>
</template>
