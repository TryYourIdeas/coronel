<script setup lang="ts">
import { afmToForm, emptyAfmForm, formToAfm, validateAfmForm, type AfmFormState } from '~~/shared/afm-form'

const props = defineProps<{
  mode: 'create' | 'edit'
  agentId?: string
}>()

const router = useRouter()

const state = ref<AfmFormState>(emptyAfmForm())
const serverFieldErrors = ref<Record<string, string>>({})
const formError = ref('')
const saveError = ref('')
const saving = ref(false)
const loading = ref(props.mode === 'edit')
const loadError = ref('')
const tab = ref<'structured' | 'raw'>('structured')
const rawText = ref('')
const rawParseError = ref('')
const skipGuard = ref(false)

const initial = ref('')

const errors = computed(() => ({ ...validateAfmForm(state.value), ...serverFieldErrors.value }))
const valid = computed(() => Object.keys(errors.value).length === 0 && !rawParseError.value)
const dirty = computed(() => JSON.stringify(state.value) !== initial.value)

function snapshot() {
  initial.value = JSON.stringify(state.value)
}

if (props.mode === 'edit' && props.agentId) {
  try {
    const detail = await $fetch<{ raw: string }>(`/api/agents/${props.agentId}`)
    const parsed = afmToForm(detail.raw)
    if ('error' in parsed) {
      loadError.value = parsed.error
    }
    else {
      state.value = parsed.state
      snapshot()
    }
  }
  catch (err: any) {
    loadError.value = err?.data?.statusMessage || 'Could not load the agent specification.'
  }
  finally {
    loading.value = false
  }
}
else {
  snapshot()
}

function switchTab(next: 'structured' | 'raw') {
  if (next === tab.value) return
  if (next === 'raw') {
    rawText.value = formToAfm(state.value)
    rawParseError.value = ''
  }
  else {
    const parsed = afmToForm(rawText.value)
    if ('error' in parsed) {
      rawParseError.value = parsed.error
      return
    }
    state.value = parsed.state
    rawParseError.value = ''
  }
  tab.value = next
}

async function save() {
  if (!valid.value || saving.value) return
  saving.value = true
  saveError.value = ''
  serverFieldErrors.value = {}
  formError.value = ''
  const raw = tab.value === 'raw' ? rawText.value : formToAfm(state.value)
  try {
    if (props.mode === 'create') {
      await $fetch('/api/agents', { method: 'POST', body: { raw } })
    }
    else {
      await $fetch(`/api/agents/${props.agentId}`, { method: 'PUT', body: { raw } })
    }
    skipGuard.value = true
    await router.push('/agents')
  }
  catch (err: any) {
    const data = err?.data?.data
    if (data?.fields) serverFieldErrors.value = data.fields
    if (data?.form) formError.value = data.form
    saveError.value = err?.data?.statusMessage || 'Save failed. Your input has been kept — fix the issue and try again.'
  }
  finally {
    saving.value = false
  }
}

function cancel() {
  skipGuard.value = true
  router.push('/agents')
}

onBeforeRouteLeave(() => {
  if (skipGuard.value || !dirty.value) return true
  return confirm('You have unsaved changes. Leave the form and discard them?')
})

function onBeforeUnload(event: BeforeUnloadEvent) {
  if (dirty.value && !skipGuard.value) {
    event.preventDefault()
    event.returnValue = ''
  }
}

onMounted(() => window.addEventListener('beforeunload', onBeforeUnload))
onUnmounted(() => window.removeEventListener('beforeunload', onBeforeUnload))

const field = (key: keyof AfmFormState) => ({
  class: { 'field-error': !!errors.value[key as string] },
})
</script>

<template>
  <div>
    <NuxtLink to="/agents" class="muted">&larr; Agents</NuxtLink>
    <div class="page-header">
      <h1>{{ mode === 'create' ? 'Add agent' : `Edit ${agentId}` }}</h1>
    </div>

    <p v-if="loadError" class="card trace-error">{{ loadError }}</p>

    <form v-else class="card agent-form" @submit.prevent="save">
      <div class="row agent-form-tabs">
        <button type="button" :class="{ 'tab-active': tab === 'structured' }" @click="switchTab('structured')">Structured</button>
        <button type="button" :class="{ 'tab-active': tab === 'raw' }" @click="switchTab('raw')">Raw markdown</button>
      </div>

      <p v-if="formError" class="agent-form-error">{{ formError }}</p>
      <p v-if="rawParseError" class="agent-form-error">{{ rawParseError }} Fix it in the raw editor before switching back.</p>
      <p v-if="saveError" class="agent-form-error" data-testid="save-error">{{ saveError }}</p>

      <div v-if="tab === 'structured'" class="form-grid agent-form-grid">
        <label>
          Name *
          <input v-model="state.name" v-bind="field('name')" placeholder="my-agent" required>
          <span v-if="errors.name" class="field-message">{{ errors.name }}</span>
        </label>
        <label>
          Description
          <input v-model="state.description" placeholder="What this agent does (defaults to the Role paragraph)">
        </label>
        <label>
          Version
          <input v-model="state.version" v-bind="field('version')" placeholder="1.0.0">
          <span v-if="errors.version" class="field-message">{{ errors.version }}</span>
        </label>
        <label>
          Spec version
          <input v-model="state.specVersion" placeholder="0.4.0">
        </label>
        <label>
          Author
          <input v-model="state.author" placeholder="Name <email>">
        </label>
        <label>
          License
          <input v-model="state.license" placeholder="MIT">
        </label>
        <label>
          Icon URL
          <input v-model="state.iconUrl" v-bind="field('iconUrl')" placeholder="https://…">
          <span v-if="errors.iconUrl" class="field-message">{{ errors.iconUrl }}</span>
        </label>
        <label>
          Max iterations
          <input v-model="state.maxIterations" v-bind="field('maxIterations')" placeholder="e.g. 12">
          <span v-if="errors.maxIterations" class="field-message">{{ errors.maxIterations }}</span>
        </label>
        <label>
          Model name
          <input v-model="state.modelName" placeholder="served by your Anthropic-compatible endpoint">
        </label>
        <label>
          Model provider
          <input v-model="state.modelProvider" placeholder="anthropic">
        </label>
        <label>
          Model URL
          <input v-model="state.modelUrl" placeholder="https://…">
        </label>
        <label class="span-2">
          Role (# Role section) *
          <textarea v-model="state.role" v-bind="field('role')" rows="3" placeholder="Who the agent is and what it is responsible for" />
          <span v-if="errors.role" class="field-message">{{ errors.role }}</span>
        </label>
        <label class="span-2">
          Instructions (# Instructions section) *
          <textarea v-model="state.instructions" v-bind="field('instructions')" rows="6" placeholder="- Rules the agent follows…" />
          <span v-if="errors.instructions" class="field-message">{{ errors.instructions }}</span>
        </label>
      </div>

      <label v-else class="column-stack">
        <span class="muted">Full Agent-Flavored Markdown document</span>
        <textarea v-model="rawText" class="agent-raw-editor" rows="24" spellcheck="false" />
      </label>

      <div class="row agent-form-actions">
        <button type="submit" :disabled="!valid || saving">
          {{ saving ? 'Saving…' : (mode === 'create' ? 'Create agent' : 'Save changes') }}
        </button>
        <button type="button" class="secondary" :disabled="saving" @click="cancel">Cancel</button>
        <span v-if="dirty" class="muted">Unsaved changes</span>
      </div>
    </form>
  </div>
</template>
