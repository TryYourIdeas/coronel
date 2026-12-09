<script setup lang="ts">
import type { Project, ResearchQuestion, ResearchResult, WorkReport } from '~~/shared/types'

const { data: projects, refresh: refreshProjects } = await useFetch<Project[]>('/api/projects')
const { data: questions, refresh: refreshQuestions } = await useFetch<ResearchQuestion[]>('/api/questions')
const { data: results, refresh: refreshResults } = await useFetch<ResearchResult[]>('/api/results')
const { data: reports, refresh: refreshReports } = await useFetch<WorkReport[]>('/api/reports')

const form = reactive({ name: '', description: '', owner: '' })
const error = ref('')

function countFor(items: { projectId: string }[], projectId: string): number {
  return items.filter(item => item.projectId === projectId).length
}

async function createProject() {
  if (!form.name.trim()) {
    error.value = 'Name is required'
    return
  }
  error.value = ''
  try {
    const project = await $fetch<Project>('/api/projects', {
      method: 'POST',
      body: {
        name: form.name.trim(),
        description: form.description.trim(),
        owner: form.owner.trim(),
      },
    })
    Object.assign(form, { name: '', description: '', owner: '' })
    await Promise.all([refreshProjects(), refreshQuestions(), refreshResults(), refreshReports()])
    await navigateTo(`/projects/${project.id}`)
  }
  catch (err: any) {
    error.value = err?.data?.statusMessage ?? err?.message ?? 'Failed to create the project'
  }
}

async function removeProject(project: Project) {
  if (!confirm(`Delete project "${project.name}" and all of its questions, results and reports?`)) return
  await $fetch(`/api/projects/${project.id}`, { method: 'DELETE' })
  await Promise.all([refreshProjects(), refreshQuestions(), refreshResults(), refreshReports()])
}
</script>

<template>
  <div>
    <div class="breadcrumb">
      <NuxtLink to="/">Products</NuxtLink>
      <span class="sep">/</span>
      <span>Projects</span>
    </div>

    <div class="page-header">
      <h1>Research projects</h1>
    </div>

    <p v-if="error" class="error-message" role="alert">{{ error }}</p>

    <form class="card" @submit.prevent="createProject">
      <div class="form-grid">
        <label>
          Name
          <input v-model="form.name" placeholder="Project name" required>
        </label>
        <label>
          Owner
          <input v-model="form.owner" placeholder="Owner (optional)">
        </label>
        <label>
          Description
          <input v-model="form.description" placeholder="Short description">
        </label>
        <button type="submit">Create project</button>
      </div>
    </form>

    <ul v-if="projects?.length" class="item-list">
      <li v-for="project in projects" :key="project.id" class="card row">
        <NuxtLink :to="`/projects/${project.id}`" class="grow column-stack">
          <strong>{{ project.name }}</strong>
          <span v-if="project.description" class="muted">{{ project.description }}</span>
          <span v-if="project.owner" class="muted">Owner: {{ project.owner }}</span>
        </NuxtLink>
        <span class="badge status--backlog" :title="`Questions in this project: ${countFor(questions ?? [], project.id)}`">
          {{ countFor(questions ?? [], project.id) }} {{ countFor(questions ?? [], project.id) === 1 ? 'question' : 'questions' }}
        </span>
        <span class="badge status--backlog" :title="`Results in this project: ${countFor(results ?? [], project.id)}`">
          {{ countFor(results ?? [], project.id) }} {{ countFor(results ?? [], project.id) === 1 ? 'result' : 'results' }}
        </span>
        <span class="badge status--backlog" :title="`Reports in this project: ${countFor(reports ?? [], project.id)}`">
          {{ countFor(reports ?? [], project.id) }} {{ countFor(reports ?? [], project.id) === 1 ? 'report' : 'reports' }}
        </span>
        <button class="danger" title="Delete project" @click="removeProject(project)">Delete</button>
      </li>
    </ul>
    <p v-else class="muted">No projects yet. Create one above.</p>
  </div>
</template>