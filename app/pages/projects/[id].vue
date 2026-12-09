<script setup lang="ts">
import type { Project, ResearchQuestion, ResearchResult, WorkReport } from '~~/shared/types'

const projectId = useRoute().params.id as string

const { data: project, refresh: refreshProject } = await useFetch<Project>(`/api/projects/${projectId}`)
const { data: questions, refresh: refreshQuestions } = await useFetch<ResearchQuestion[]>('/api/questions', { query: { projectId } })
const { data: results, refresh: refreshResults } = await useFetch<ResearchResult[]>('/api/results', { query: { projectId } })
const { data: reports, refresh: refreshReports } = await useFetch<WorkReport[]>('/api/reports', { query: { projectId } })

const error = ref('')
const message = ref('')

function errorMessage(err: any): string {
  return err?.data?.statusMessage ?? err?.message ?? 'Request failed'
}

const projectForm = reactive({ name: '', description: '', owner: '' })
watchEffect(() => {
  if (project.value) {
    projectForm.name = project.value.name
    projectForm.description = project.value.description ?? ''
    projectForm.owner = project.value.owner ?? ''
  }
})

async function saveProject() {
  if (!projectForm.name.trim()) {
    error.value = 'Name is required'
    return
  }
  error.value = ''
  try {
    await $fetch(`/api/projects/${projectId}`, {
      method: 'PUT',
      body: {
        name: projectForm.name.trim(),
        description: projectForm.description.trim(),
        owner: projectForm.owner.trim(),
      },
    })
    message.value = 'Project saved'
    await refreshProject()
  }
  catch (err) {
    error.value = errorMessage(err)
  }
}

async function removeProject() {
  if (!confirm(`Delete project "${project.value?.name}" and all of its research data?`)) return
  await $fetch(`/api/projects/${projectId}`, { method: 'DELETE' })
  await navigateTo('/projects')
}

const questionForm = reactive({ title: '', description: '' })

async function addQuestion() {
  if (!questionForm.title.trim()) {
    error.value = 'Question title is required'
    return
  }
  error.value = ''
  try {
    await $fetch('/api/questions', {
      method: 'POST',
      body: {
        projectId,
        title: questionForm.title.trim(),
        description: questionForm.description.trim(),
      },
    })
    Object.assign(questionForm, { title: '', description: '' })
    await refreshQuestions()
  }
  catch (err) {
    error.value = errorMessage(err)
  }
}

const editingQuestionId = ref('')
const questionDraft = reactive({ title: '', description: '' })

function startQuestionEdit(question: ResearchQuestion) {
  editingQuestionId.value = question.id
  questionDraft.title = question.title
  questionDraft.description = question.description ?? ''
}

function cancelQuestionEdit() {
  editingQuestionId.value = ''
}

async function saveQuestion(id: string) {
  if (!questionDraft.title.trim()) {
    error.value = 'Question title is required'
    return
  }
  error.value = ''
  try {
    await $fetch(`/api/questions/${id}`, {
      method: 'PUT',
      body: {
        title: questionDraft.title.trim(),
        description: questionDraft.description.trim(),
      },
    })
    editingQuestionId.value = ''
    await refreshQuestions()
  }
  catch (err) {
    error.value = errorMessage(err)
  }
}

async function removeQuestion(question: ResearchQuestion) {
  if (!confirm('Delete this question and its result?')) return
  await $fetch(`/api/questions/${question.id}`, { method: 'DELETE' })
  await Promise.all([refreshQuestions(), refreshResults()])
}

const resultByQuestion = computed(() => {
  const map: Record<string, ResearchResult> = {}
  for (const result of results.value ?? []) map[result.questionId] = result
  return map
})

const editingResultFor = ref('')
const resultDraft = reactive({ text: '', references: '' })

function startResultEdit(question: ResearchQuestion) {
  const existing = resultByQuestion.value[question.id]
  resultDraft.text = existing?.text ?? ''
  resultDraft.references = (existing?.references ?? []).join('\n')
  editingResultFor.value = question.id
}

function cancelResultEdit() {
  editingResultFor.value = ''
}

async function saveResult(question: ResearchQuestion) {
  const text = resultDraft.text.trim()
  if (!text) {
    error.value = 'Result text is required'
    return
  }
  const references = resultDraft.references.split('\n').map(line => line.trim()).filter(Boolean)
  error.value = ''
  try {
    const existing = resultByQuestion.value[question.id]
    if (existing) {
      await $fetch(`/api/results/${existing.id}`, { method: 'PUT', body: { text, references } })
    }
    else {
      await $fetch('/api/results', {
        method: 'POST',
        body: { projectId, questionId: question.id, text, references },
      })
    }
    editingResultFor.value = ''
    await refreshResults()
  }
  catch (err) {
    error.value = errorMessage(err)
  }
}

async function removeResult(result: ResearchResult) {
  if (!confirm('Delete this result?')) return
  await $fetch(`/api/results/${result.id}`, { method: 'DELETE' })
  await refreshResults()
}

const reportForm = reactive({ title: '' })

async function createReport() {
  if (!reportForm.title.trim()) {
    error.value = 'Report title is required'
    return
  }
  error.value = ''
  try {
    const report = await $fetch<WorkReport>('/api/reports', {
      method: 'POST',
      body: {
        projectId,
        title: reportForm.title.trim(),
        content: '',
        references: [],
      },
    })
    reportForm.title = ''
    await refreshReports()
    await navigateTo(`/reports/${report.id}`)
  }
  catch (err) {
    error.value = errorMessage(err)
  }
}

async function removeReport(report: WorkReport) {
  if (!confirm(`Delete report "${report.title}" and its version history?`)) return
  await $fetch(`/api/reports/${report.id}`, { method: 'DELETE' })
  await refreshReports()
}

const reportTarget = reactive<Record<string, string>>({})
const addMessage = ref('')

async function addResultToReport(result: ResearchResult) {
  const reportId = reportTarget[result.id]
  if (!reportId) {
    addMessage.value = 'Choose a report first'
    return
  }
  const report = (reports.value ?? []).find(candidate => candidate.id === reportId)
  if (!report) return
  addMessage.value = ''
  try {
    const references = [
      ...(report.references ?? []),
      ...(result.references ?? []).map(text => ({
        resultId: result.id,
        questionId: result.questionId,
        text,
      })),
    ]
    const content = [report.content, result.text].filter(Boolean).join('\n\n')
    await $fetch(`/api/reports/${report.id}`, {
      method: 'PUT',
      body: { content, references },
    })
    await refreshReports()
    addMessage.value = `Added to "${report.title}" — now v${(report.version ?? 1) + 1}`
  }
  catch (err) {
    error.value = errorMessage(err)
  }
}
</script>

<template>
  <div v-if="project">
    <div class="breadcrumb">
      <NuxtLink to="/projects">Projects</NuxtLink>
      <span class="sep">/</span>
      <span>{{ project.name }}</span>
    </div>

    <p v-if="error" class="error-message" role="alert">{{ error }}</p>
    <p v-if="message" class="muted" role="status">{{ message }}</p>

    <h2>Project</h2>
    <form class="card form-grid" @submit.prevent="saveProject">
      <label>
        Name
        <input v-model="projectForm.name" required>
      </label>
      <label>
        Owner
        <input v-model="projectForm.owner" placeholder="Owner">
      </label>
      <label>
        Description
        <input v-model="projectForm.description" placeholder="Short description">
      </label>
      <div class="section-actions">
        <button type="submit">Save project</button>
        <button type="button" class="danger" @click="removeProject">Delete project</button>
      </div>
    </form>

    <h2>Research questions</h2>
    <form class="card" @submit.prevent="addQuestion">
      <div class="form-grid">
        <label>
          Question
          <input v-model="questionForm.title" placeholder="What do you want to find out?" required>
        </label>
        <label>
          Details
          <input v-model="questionForm.description" placeholder="Optional context">
        </label>
        <button type="submit">Add question</button>
      </div>
    </form>

    <div v-if="questions?.length" class="column-stack">
      <div v-for="question in questions" :key="question.id" class="card column-stack">
        <form v-if="editingQuestionId === question.id" class="form-stack" @submit.prevent="saveQuestion(question.id)">
          <label>
            Question
            <input v-model="questionDraft.title" required>
          </label>
          <label>
            Details
            <textarea v-model="questionDraft.description" rows="2" />
          </label>
          <div class="section-actions">
            <button type="submit">Save question</button>
            <button type="button" class="secondary" @click="cancelQuestionEdit">Cancel</button>
          </div>
        </form>
        <div v-else class="row">
          <div class="grow column-stack">
            <strong>{{ question.title }}</strong>
            <span v-if="question.description" class="muted">{{ question.description }}</span>
          </div>
          <button class="secondary" @click="startQuestionEdit(question)">Edit question</button>
          <button class="danger" @click="removeQuestion(question)">Delete question</button>
        </div>

        <div class="result-block">
          <form v-if="editingResultFor === question.id" class="form-stack" @submit.prevent="saveResult(question)">
            <label>
              Result
              <textarea v-model="resultDraft.text" rows="4" placeholder="What did you find?" />
            </label>
            <label>
              References (one per line)
              <textarea v-model="resultDraft.references" rows="3" placeholder="https://… or a citation" />
            </label>
            <div class="section-actions">
              <button type="submit">Save result</button>
              <button type="button" class="secondary" @click="cancelResultEdit">Cancel</button>
            </div>
          </form>
          <template v-else-if="resultByQuestion[question.id]">
            <p class="result-text">{{ resultByQuestion[question.id].text }}</p>
            <ul v-if="resultByQuestion[question.id].references.length" class="reference-list">
              <li v-for="reference in resultByQuestion[question.id].references" :key="reference">{{ reference }}</li>
            </ul>
            <div class="section-actions">
              <button class="secondary" @click="startResultEdit(question)">Edit result</button>
              <button class="danger" @click="removeResult(resultByQuestion[question.id])">Delete result</button>
            </div>
            <div v-if="reports?.length" class="section-actions">
              <select v-model="reportTarget[resultByQuestion[question.id].id]">
                <option value="" disabled>
                  Add to report…
                </option>
                <option v-for="report in reports" :key="report.id" :value="report.id">
                  {{ report.title }} (v{{ report.version }})
                </option>
              </select>
              <button class="secondary" @click="addResultToReport(resultByQuestion[question.id])">Add result to report</button>
            </div>
            <p v-if="addMessage" class="muted">{{ addMessage }}</p>
          </template>
          <div v-else class="section-actions">
            <button class="secondary" @click="startResultEdit(question)">Record result</button>
          </div>
        </div>
      </div>
    </div>
    <p v-else class="muted">No questions yet. Add the first one above.</p>

    <h2>Work reports</h2>
    <form class="card" @submit.prevent="createReport">
      <div class="form-grid">
        <label>
          Report title
          <input v-model="reportForm.title" placeholder="e.g. Findings on X" required>
        </label>
        <button type="submit">Create report</button>
      </div>
    </form>
    <ul v-if="reports?.length" class="item-list">
      <li v-for="report in reports" :key="report.id" class="card row">
        <NuxtLink :to="`/reports/${report.id}`" class="grow column-stack">
          <strong>{{ report.title }}</strong>
          <span class="muted">Version {{ report.version }}</span>
        </NuxtLink>
        <a class="button-link secondary" :href="`/api/reports/${report.id}/export`">Export</a>
        <button class="danger" @click="removeReport(report)">Delete</button>
      </li>
    </ul>
    <p v-else class="muted">No reports yet. Create one to combine results.</p>
  </div>
  <div v-else>
    <h1>Project not found</h1>
    <NuxtLink to="/projects">Back to projects</NuxtLink>
  </div>
</template>

<style scoped>
.result-block {
  border-top: 1px solid var(--border);
  padding-top: 0.5rem;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.result-text {
  white-space: pre-wrap;
  margin: 0;
}

.reference-list {
  margin: 0;
  padding-left: 1.25rem;
  font-size: 0.85rem;
  color: var(--muted);
}
</style>