<script setup lang="ts">
interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
  actions?: string[]
}

const { context } = useAiContext()

const messages = useState<ChatMessage[]>('ai-chat-messages', () => [])
const input = ref('')
const open = ref(false)
const busy = ref(false)
const error = ref<string | null>(null)
const scroller = ref<HTMLElement | null>(null)

async function send() {
  const text = input.value.trim()
  const ctx = context.value
  if (!text || busy.value || !ctx) return
  input.value = ''
  error.value = null
  messages.value = [...messages.value, { role: 'user', content: text }]
  busy.value = true
  try {
    const forms: Record<string, Record<string, any>> = {}
    for (const [name, form] of Object.entries(ctx.forms)) {
      forms[name] = { ...toRaw(form) }
    }
    const res = await $fetch<{
      reply: string
      formUpdates: { form: string, fields: Record<string, any> }[]
      dataChanges: string[]
    }>('/api/ai/chat', {
      method: 'POST',
      body: {
        messages: messages.value.map(m => ({ role: m.role, content: m.content })),
        context: { kind: ctx.kind, entity: ctx.getEntity(), children: ctx.getChildren(), forms },
      },
    })
    for (const update of res.formUpdates) {
      const form = ctx.forms[update.form]
      if (form) Object.assign(form, update.fields)
    }
    if (res.dataChanges.length) await ctx.refresh()
    const notes = [
      ...res.dataChanges,
      ...res.formUpdates.map(u => `Filled "${u.form}" form`),
    ]
    messages.value = [...messages.value, { role: 'assistant', content: res.reply, actions: notes }]
  }
  catch (err: any) {
    error.value = err?.data?.statusMessage || err?.data?.message || err?.message || 'AI request failed'
  }
  finally {
    busy.value = false
    await nextTick()
    scroller.value?.scrollTo({ top: scroller.value.scrollHeight })
  }
}

function reset() {
  messages.value = []
  error.value = null
}
</script>

<template>
  <div v-if="context" class="ai-root">
    <button v-if="!open" type="button" class="ai-fab" @click="open = true">
      AI Assistant
    </button>
    <section v-else class="ai-panel" aria-label="AI assistant">
      <header class="ai-panel-header">
        <strong>AI Assistant</strong>
        <span v-if="context" class="badge status--todo">{{ context.kind }}</span>
        <span class="ai-panel-actions">
          <button type="button" class="ai-header-btn" title="Clear conversation" @click="reset">Clear</button>
          <button type="button" class="ai-header-btn" title="Minimize" @click="open = false">&#8211;</button>
        </span>
      </header>
      <div ref="scroller" class="ai-messages">
        <p v-if="!messages.length" class="muted ai-hint">
          Ask me to edit this {{ context?.kind }}'s title or description, add stories/tasks, or fill the form on screen.
        </p>
        <div v-for="(message, index) in messages" :key="index" class="ai-msg" :class="`ai-msg--${message.role}`">
          <div class="ai-bubble">{{ message.content }}</div>
          <div v-if="message.actions?.length" class="ai-action-list">
            <span v-for="(action, i) in message.actions" :key="i" class="ai-action">{{ action }}</span>
          </div>
        </div>
        <div v-if="busy" class="ai-msg ai-msg--assistant">
          <div class="ai-bubble ai-thinking">Thinking…</div>
        </div>
        <p v-if="error" class="ai-error">{{ error }}</p>
      </div>
      <form class="ai-input-row" @submit.prevent="send">
        <input v-model="input" placeholder="Ask the AI…" :disabled="busy" autofocus>
        <button type="submit" :disabled="busy || !input.trim()">Send</button>
      </form>
    </section>
  </div>
</template>
