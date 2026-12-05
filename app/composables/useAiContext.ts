import { shallowRef } from 'vue'

export interface AiContextData {
  kind: 'product' | 'epic' | 'story'
  getEntity: () => Record<string, any> | null
  getChildren: () => Record<string, any>[]
  forms: Record<string, Record<string, any>>
  refresh: () => Promise<unknown>
}

// Module-level on purpose: holds functions (getters/refresh) that must not go
// through useState's SSR payload serialization. Only ever set on the client.
const aiContext = shallowRef<AiContextData | null>(null)

export function useAiContext() {
  function setAiContext(context: AiContextData) {
    if (import.meta.client) aiContext.value = context
  }
  // Pages set their context during setup, which runs BEFORE the previous
  // page unmounts under Suspense — only clear if it is still ours.
  function clearAiContext(context: AiContextData) {
    if (import.meta.client && aiContext.value === context) aiContext.value = null
  }
  return { context: aiContext, setAiContext, clearAiContext }
}
