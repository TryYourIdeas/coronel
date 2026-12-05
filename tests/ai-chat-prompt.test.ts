import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { composeAiChatPrompt, DEFAULT_AI_CHAT_PROMPT, loadAiChatBody } from '../server/utils/ai-chat-prompt'

const STATUSES = ['backlog', 'todo', 'in_progress', 'finished', 'done', 'cancelled']

const context = {
  kind: 'story' as const,
  entity: { id: 's1', title: 'A story' },
  children: [{ id: 't1', title: 'A task' }],
  forms: { taskForm: { title: '' } },
}
const toolNames = ['update_entity', 'create_task', 'fill_form']

describe('composeAiChatPrompt', () => {
  it('uses the AFM body when provided', () => {
    const prompt = composeAiChatPrompt(context, toolNames, '# Role\n\nCustom chat body.\n', STATUSES)
    expect(prompt).toContain('Custom chat body.')
    expect(prompt).not.toContain(DEFAULT_AI_CHAT_PROMPT)
  })

  it('falls back to the embedded default when the body is missing', () => {
    const prompt = composeAiChatPrompt(context, toolNames, null, STATUSES)
    expect(prompt).toContain(DEFAULT_AI_CHAT_PROMPT)
  })

  it('always appends the runtime sections that must reflect live state', () => {
    for (const body of [null, '# Role\n\nx\n']) {
      const prompt = composeAiChatPrompt(context, toolNames, body, STATUSES)
      expect(prompt).toContain('"id":"s1"')
      expect(prompt).toContain('"taskForm"')
      expect(prompt).toContain('update_entity, create_task, fill_form')
      expect(prompt).toContain('backlog, todo, in_progress, finished, done, cancelled')
    }
  })

  it('default prompt keeps the fill_form vs direct-edit guidance', () => {
    expect(DEFAULT_AI_CHAT_PROMPT).toContain('fill_form')
    expect(DEFAULT_AI_CHAT_PROMPT).toContain('Prefer tools')
  })
})

describe('loadAiChatBody', () => {
  let savedDir: string | undefined

  beforeEach(() => {
    savedDir = process.env.AGENTS_DIR
  })
  afterEach(() => {
    if (savedDir === undefined) delete process.env.AGENTS_DIR
    else process.env.AGENTS_DIR = savedDir
  })

  it('reads the ai-chat definition body from the agents directory', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ai-chat-def-'))
    writeFileSync(join(dir, 'ai-chat.afm.md'), '---\nname: ai-chat\n---\n\n# Role\n\nChat helper.\n\n# Instructions\n\n- help\n')
    process.env.AGENTS_DIR = dir
    const body = loadAiChatBody()
    expect(body).toContain('Chat helper.')
    expect(body).toContain('- help')
  })

  it('returns null when no definition exists so callers use the default', () => {
    process.env.AGENTS_DIR = join(tmpdir(), 'no-ai-chat-here')
    expect(loadAiChatBody()).toBeNull()
  })
})
