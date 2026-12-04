import { connect as mqttConnect } from 'mqtt'
import { config } from './config.ts'
import { callMcpTool, listMcpTools } from './mcp.ts'
import { executeLoadSkill, loadSkillTool, loadSkills, skillIndexPrompt, type Skill } from './skills.ts'
import { loadSubagentDefs, subagentIndexPrompt, type SubagentDef } from './subagents.ts'
import { runLoop, type LoopTool } from './loop.ts'
import { executeTaskTool, taskToolDefs, type SubagentContext } from './tasks.ts'
import { createHttpTraceSink } from './trace.ts'

function log(...args: unknown[]) {
  console.log(new Date().toISOString(), ...args)
}

function baseSystemPrompt(skills: Skill[], subagentDefs: SubagentDef[]): string {
  return [
    'You are an autonomous planning agent for "Coronel Planner", a product planning app where Products contain Epics, Epics contain User Stories, and Stories contain Tasks. Valid statuses: backlog, todo, in_progress, finished, done, cancelled.',
    '',
    'Installed skills (load with load_skill before acting; start with "planner-conventions" unless the event obviously needs none):',
    skillIndexPrompt(skills),
    '',
    'Available subagents for spawn_task (each runs asynchronously in its own isolated context and returns only its final result; pass the name via the subagent parameter, omit for general-purpose):',
    subagentIndexPrompt(subagentDefs),
    '',
    'You act on the live planner data through the mcp__ tools.',
  ].join('\n')
}

const MAIN_RULES = [
  'You are woken once per planning event. Rules:',
  '- Act only on what this event warrants; do not cascade edits to unrelated items, and touch each item at most once per run.',
  '- Events caused by your own writes are filtered out before they reach you; never try to react to your own changes.',
  '- Prefer small, high-value improvements: clarify a vague title or description, decompose a new epic into stories or a story into tasks when the content clearly implies them, fix an obviously wrong status.',
  '- You have no delete tools and cannot create products; never try.',
  '- For substantial self-contained work, delegate with spawn_task and collect the outcome with get_task_result.',
  '- If no useful action exists (e.g. a pure status change), call no tools and reply with one short sentence.',
  '- Keep your final reply under 100 words; it is logged, not shown in a UI.',
].join('\n')

const SUBAGENT_RULES = [
  'You are a subagent executing one delegated task in an isolated context.',
  '- Complete exactly the delegated work using the mcp__ tools; do not wander beyond it.',
  '- Touch each item at most once; never delete or create products.',
  '- Your final text reply is the ONLY thing returned to the delegating agent: a concise summary of what you changed (ids and titles), under 150 words.',
].join('\n')

async function main() {
  const skills = loadSkills(config.skillsDir)
  log(`skills loaded: ${skills.map(s => s.name).join(', ') || 'none'}`)
  const subagentDefs = loadSubagentDefs(config.agentsDir)
  log(`subagents loaded: ${subagentDefs.map(d => `${d.name}@${d.version}`).join(', ') || 'none'}`)

  const mcpTools = await listMcpTools()
  log(`mcp tools discovered: ${mcpTools.length}`)

  const mcpToolDefs: LoopTool[] = mcpTools.map(t => ({
    name: `mcp__${t.name}`,
    description: t.description ?? '',
    input_schema: t.inputSchema as Record<string, unknown>,
  }))

  const subagentCtx: SubagentContext = {
    tools: [...mcpToolDefs, loadSkillTool],
    system: `${baseSystemPrompt(skills, subagentDefs)}\n\n${SUBAGENT_RULES}`,
    subagents: subagentDefs,
    createSink: () => createHttpTraceSink(config.plannerBaseUrl),
    execute: async (name, input) => {
      if (name.startsWith('mcp__')) return callMcpTool(name.slice('mcp__'.length), input)
      if (name === 'load_skill') return executeLoadSkill(skills, input.name)
      return JSON.stringify({ error: `Unknown tool: ${name}` })
    },
  }

  const mainTools: LoopTool[] = [...subagentCtx.tools, ...taskToolDefs]
  const mainExecute = async (name: string, input: Record<string, any>): Promise<string> => {
    if (name.startsWith('mcp__')) return callMcpTool(name.slice('mcp__'.length), input)
    if (name === 'load_skill') return executeLoadSkill(skills, input.name)
    return executeTaskTool(name, input, subagentCtx)
  }

  const client = mqttConnect(config.mqttUrl, {
    clientId: 'planner-agent',
    reconnectPeriod: 5000,
    connectTimeout: 10000,
  })

  let queue: Promise<void> = Promise.resolve()

  async function handleEvent(topic: string, payload: Buffer) {
    let event: any
    try {
      event = JSON.parse(payload.toString())
    }
    catch (err: any) {
      log(`skipping unparsable event on ${topic}: ${err.message}`)
      return
    }
    if (event.source === 'agent') {
      log(`skip self-caused event ${topic} ${event.id}`)
      return
    }
    log(`event ${topic} id=${event.id} source=${event.source}`)
    // Rescan definitions per event: agents created or edited at runtime
    // through the Agents area take effect without restarting this process.
    subagentCtx.subagents = loadSubagentDefs(config.agentsDir)
    const mainSystem = `${baseSystemPrompt(skills, subagentCtx.subagents)}\n\n${MAIN_RULES}`
    const result = await runLoop({
      label: 'main',
      system: mainSystem,
      user: [
        'A planning event occurred in Coronel Planner. Decide whether and how to act, following your rules and skills.',
        '',
        `MQTT topic: ${topic}`,
        'Event payload (JSON):',
        JSON.stringify(event, null, 2),
      ].join('\n'),
      tools: mainTools,
      execute: mainExecute,
      tracer: createHttpTraceSink(config.plannerBaseUrl),
      traceAgent: 'event-agent',
    })
    log(`run finished (${result.steps} steps, ${result.toolCalls.length} tool calls: ${result.toolCalls.join(', ') || 'none'}) — ${result.reply.slice(0, 400)}`)
  }

  client.on('connect', () => {
    log(`mqtt connected to ${config.mqttUrl}`)
    client.subscribe('planner/events/#', { qos: 1 }, err =>
      err ? log(`subscribe failed: ${err.message}`) : log('subscribed to planner/events/#'))
  })
  client.on('error', err => log(`mqtt error: ${err.message}`))
  client.on('offline', () => log('mqtt offline; will reconnect'))
  client.on('message', (topic, payload) => {
    // Serialize: one agent run at a time keeps writes ordered and token use sane.
    queue = queue
      .then(() => handleEvent(topic, payload))
      .catch(err => log(`handler error: ${err?.message || err}`) as void)
  })

  const shutdown = () => {
    log('shutting down')
    client.end(true)
    process.exit(0)
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)

  log(`planner agent started (model ${config.model}, planner ${config.plannerBaseUrl}, max ${config.maxToolSteps} tool steps)`)
}

main().catch((err) => {
  console.error('agent failed to start:', err)
  process.exit(1)
})
