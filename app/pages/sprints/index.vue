<script setup lang="ts">
import type { Sprint } from '~~/shared/types'
import { SPRINT_DURATIONS, deriveEndDate, durationLabel, isValidSprintDate } from '~~/shared/sprints'
import type { SprintDuration } from '~~/shared/sprints'

const { data: sprints, refresh } = await useFetch<Sprint[]>('/api/sprints')

const sorted = computed(() =>
  [...(sprints.value ?? [])].sort((a, b) => b.startDate.localeCompare(a.startDate)),
)

const form = reactive({ goal: '', startDate: '', duration: 'one_week' as SprintDuration })

const previewEnd = computed(() =>
  isValidSprintDate(form.startDate) ? deriveEndDate(form.startDate, form.duration) : null,
)

const error = ref('')

function errorMessage(err: any): string {
  return err?.data?.statusMessage ?? err?.message ?? 'Request failed'
}

async function addSprint() {
  if (!form.goal.trim() || !isValidSprintDate(form.startDate)) return
  error.value = ''
  try {
    await $fetch('/api/sprints', {
      method: 'POST',
      body: { goal: form.goal.trim(), startDate: form.startDate, duration: form.duration },
    })
    Object.assign(form, { goal: '', startDate: '', duration: 'one_week' })
    await refresh()
  }
  catch (err) {
    error.value = errorMessage(err)
  }
}

async function toggleActive(sprint: Sprint) {
  error.value = ''
  try {
    await $fetch(`/api/sprints/${sprint.id}`, { method: 'PUT', body: { active: !sprint.active } })
    await refresh()
  }
  catch (err) {
    error.value = errorMessage(err)
  }
}

async function removeSprint(sprint: Sprint) {
  if (!confirm(`Delete sprint "${sprint.goal}"? Assigned stories return to the backlog.`)) return
  await $fetch(`/api/sprints/${sprint.id}`, { method: 'DELETE' })
  await refresh()
}
</script>

<template>
  <div>
    <div class="breadcrumb">
      <NuxtLink to="/">Products</NuxtLink>
      <span class="sep">/</span>
      <span>Sprints</span>
    </div>

    <div class="page-header">
      <h1>Sprints</h1>
    </div>

    <p v-if="error" class="error-message" role="alert">{{ error }}</p>

    <h2>New sprint</h2>
    <form class="card form-grid" @submit.prevent="addSprint">
      <label>
        Goal
        <input v-model="form.goal" placeholder="What this sprint should achieve" required>
      </label>
      <label>
        Start date
        <input v-model="form.startDate" type="date" required>
      </label>
      <label>
        Duration
        <select v-model="form.duration">
          <option v-for="duration in SPRINT_DURATIONS" :key="duration" :value="duration">
            {{ durationLabel(duration) }}
          </option>
        </select>
      </label>
      <div class="id-item">
        <span class="muted">End date (derived)</span>
        <div><strong>{{ previewEnd ?? '—' }}</strong></div>
      </div>
      <div class="section-actions">
        <button type="submit">Create sprint</button>
      </div>
    </form>

    <h2>All sprints</h2>
    <ul v-if="sorted.length" class="item-list">
      <li v-for="sprint in sorted" :key="sprint.id" class="card row">
        <NuxtLink :to="`/sprints/${sprint.id}`" class="grow column-stack">
          <strong>{{ sprint.goal }}</strong>
          <span class="muted">
            {{ sprint.startDate }} → {{ sprint.endDate }} · {{ durationLabel(sprint.duration) }}
          </span>
        </NuxtLink>
        <span v-if="sprint.active" class="badge status--in_progress">Active</span>
        <button class="secondary" @click="toggleActive(sprint)">
          {{ sprint.active ? 'Deactivate' : 'Activate' }}
        </button>
        <button class="danger" title="Delete sprint" @click="removeSprint(sprint)">Delete</button>
      </li>
    </ul>
    <p v-else class="muted">No sprints yet.</p>
  </div>
</template>
