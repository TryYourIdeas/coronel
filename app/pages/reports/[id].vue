<script setup lang="ts">
import type { Project, ReportReference, ReportVersion, WorkReport } from '~~/shared/types'
import type { DiffLine } from '~~/shared/reports'

const reportId = useRoute().params.id as string

const { data: report, refresh: refreshReport } = await useFetch<WorkReport>(`/api/reports/${reportId}`)
const { data: versions, refresh: refreshVersions } = await useFetch<ReportVersion[]>('/api/reportVersions', { query: { reportId } })
const { data: project } = await useAsyncData(
  `report-project-${reportId}`,
  () => (report.value?.projectId ? $fetch<Project>(`/api/projects/${report.value.projectId}`) : null),
  { watch: [report] },
)

const sortedVersions = computed(() => [...(versions.value ?? [])].sort((a, b) => b.version - a.version))

const form = reactive({ title: '', content: '' })
watchEffect(() => {
  if (report.value) {
    form.title = report.value.title
    form.content = report.value.content ?? ''
  }
})

const error = ref('')
const message = ref('')

function errorMessage(err: any): string {
  return err?.data?.statusMessage ?? err?.message ?? 'Request failed'
}

async function saveReport() {
  if (!form.title.trim()) {
    error.value = 'Title is required'
    return
  }
  error.value = ''
  try {
    await $fetch(`/api/reports/${reportId}`, {
      method: 'PUT',
      body: { title: form.title.trim(), content: form.content },
    })
    message.value = 'Report saved'
    await Promise.all([refreshReport(), refreshVersions()])
  }
  catch (err) {
    error.value = errorMessage(err)
  }
}

async function removeReference(index: number) {
  const references = [...(report.value?.references ?? [])]
  references.splice(index, 1)
  error.value = ''
  try {
    await $fetch(`/api/reports/${reportId}`, {
      method: 'PUT',
      body: { references },
    })
    await Promise.all([refreshReport(), refreshVersions()])
  }
  catch (err) {
    error.value = errorMessage(err)
  }
}

const viewedVersion = ref<ReportVersion | null>(null)

function viewVersion(version: ReportVersion) {
  viewedVersion.value = version
}

function closeVersion() {
  viewedVersion.value = null
}

const fromVersion = ref('')
const toVersion = ref('')
const diff = ref<{
  lines: DiffLine[]
  references: { added: ReportReference[], removed: ReportReference[] }
} | null>(null)
const diffError = ref('')

watch(sortedVersions, (list) => {
  if (!list.length) return
  if (!toVersion.value) toVersion.value = String(list[0].version)
  if (!fromVersion.value && list[1]) fromVersion.value = String(list[1].version)
}, { immediate: true })

async function compareVersions() {
  diffError.value = ''
  diff.value = null
  if (!fromVersion.value || !toVersion.value) {
    diffError.value = 'Select two versions to compare'
    return
  }
  try {
    diff.value = await $fetch(`/api/reports/${reportId}/diff`, {
      query: { from: fromVersion.value, to: toVersion.value },
    })
  }
  catch (err) {
    diffError.value = errorMessage(err)
  }
}

function formatDate(value: string): string {
  return value.slice(0, 19).replace('T', ' ')
}
</script>

<template>
  <div v-if="report">
    <div class="breadcrumb">
      <NuxtLink to="/projects">Projects</NuxtLink>
      <template v-if="project">
        <span class="sep">/</span>
        <NuxtLink :to="`/projects/${project.id}`">{{ project.name }}</NuxtLink>
      </template>
      <span class="sep">/</span>
      <span>{{ report.title }}</span>
    </div>

    <div class="page-header">
      <h1>{{ report.title }}</h1>
      <span class="badge status--backlog">v{{ report.version }}</span>
      <a class="button-link secondary" :href="`/api/reports/${reportId}/export`">Export Markdown</a>
    </div>

    <p v-if="error" class="error-message" role="alert">{{ error }}</p>
    <p v-if="message" class="muted" role="status">{{ message }}</p>

    <h2>Report</h2>
    <form class="card form-stack" @submit.prevent="saveReport">
      <label>
        Title
        <input v-model="form.title" required>
      </label>
      <label>
        Content
        <textarea v-model="form.content" rows="14" placeholder="Combine and edit text from your results…" />
      </label>
      <div class="section-actions">
        <button type="submit">Save report</button>
        <span class="muted">Saving creates a new version.</span>
      </div>
    </form>

    <h2>References</h2>
    <div class="card">
      <ul v-if="report.references.length" class="reference-list">
        <li v-for="(reference, index) in report.references" :key="`${reference.resultId}-${index}`">
          {{ reference.text }}
          <span class="muted">(question {{ reference.questionId }})</span>
          <button class="danger" title="Remove reference" @click="removeReference(index)">Remove</button>
        </li>
      </ul>
      <p v-else class="muted">No references yet. Add a result to this report from the project view.</p>
    </div>

    <h2>Version history</h2>
    <ul v-if="sortedVersions.length" class="item-list">
      <li v-for="version in sortedVersions" :key="version.id" class="card row">
        <div class="grow column-stack">
          <strong>Version {{ version.version }}</strong>
          <span class="muted">{{ formatDate(version.createdAt) }}</span>
        </div>
        <button class="secondary" @click="viewVersion(version)">View</button>
        <a class="button-link secondary" :href="`/api/reports/${reportId}/export?version=${version.version}`">Export</a>
      </li>
    </ul>
    <p v-else class="muted">No versions yet.</p>

    <div v-if="viewedVersion" class="card column-stack">
      <div class="row">
        <strong class="grow">Version {{ viewedVersion.version }} (read-only)</strong>
        <span class="muted">{{ formatDate(viewedVersion.createdAt) }}</span>
        <button class="secondary" @click="closeVersion">Close</button>
      </div>
      <h3>{{ viewedVersion.title }}</h3>
      <p class="result-text">{{ viewedVersion.content }}</p>
      <ul v-if="viewedVersion.references.length" class="reference-list">
        <li v-for="(reference, index) in viewedVersion.references" :key="index">
          {{ reference.text }} <span class="muted">(question {{ reference.questionId }})</span>
        </li>
      </ul>
    </div>

    <h2>Compare versions</h2>
    <div class="card form-grid">
      <label>
        From
        <select v-model="fromVersion">
          <option v-for="version in sortedVersions" :key="version.id" :value="String(version.version)">
            v{{ version.version }}
          </option>
        </select>
      </label>
      <label>
        To
        <select v-model="toVersion">
          <option v-for="version in sortedVersions" :key="version.id" :value="String(version.version)">
            v{{ version.version }}
          </option>
        </select>
      </label>
      <div class="section-actions">
        <button type="button" @click="compareVersions">Compare</button>
      </div>
    </div>
    <p v-if="diffError" class="error-message" role="alert">{{ diffError }}</p>
    <div v-if="diff" class="column-stack">
      <div class="diff">
        <div
          v-for="(line, index) in diff.lines"
          :key="index"
          class="diff-line"
          :class="`diff-line--${line.type}`"
        >{{ line.text }}</div>
      </div>
      <div v-if="diff.references.added.length || diff.references.removed.length" class="column-stack">
        <div v-if="diff.references.added.length">
          <strong>Added references</strong>
          <ul class="reference-list">
            <li v-for="(reference, index) in diff.references.added" :key="`added-${index}`">{{ reference.text }}</li>
          </ul>
        </div>
        <div v-if="diff.references.removed.length">
          <strong>Removed references</strong>
          <ul class="reference-list">
            <li v-for="(reference, index) in diff.references.removed" :key="`removed-${index}`">{{ reference.text }}</li>
          </ul>
        </div>
      </div>
    </div>
  </div>
  <div v-else>
    <h1>Report not found</h1>
    <NuxtLink to="/projects">Back to projects</NuxtLink>
  </div>
</template>

<style scoped>
.result-text {
  white-space: pre-wrap;
  margin: 0;
}

.reference-list {
  margin: 0;
  padding-left: 1.25rem;
  font-size: 0.9rem;
}

.diff {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.85rem;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  overflow-x: auto;
}

.diff-line {
  padding: 0.1rem 0.5rem;
  white-space: pre-wrap;
}

.diff-line--added {
  background: #e3fcef;
}

.diff-line--removed {
  background: #ffebe6;
  text-decoration: line-through;
}

.diff-line--same {
  color: var(--muted);
}
</style>