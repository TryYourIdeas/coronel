import { fileURLToPath } from 'node:url'

function requireApiKey(): string {
  const key = process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN
  if (!key) {
    console.error('Missing ANTHROPIC_API_KEY (or ANTHROPIC_AUTH_TOKEN); the agent cannot run.')
    process.exit(1)
  }
  return key
}

export const config = {
  apiKey: requireApiKey(),
  baseURL: process.env.ANTHROPIC_BASE_URL || undefined,
  model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-20250514',
  mqttUrl: process.env.MQTT_URL || 'mqtt://localhost:1883',
  plannerBaseUrl: process.env.PLANNER_BASE_URL || 'http://localhost:3100',
  maxToolSteps: Number(process.env.MAX_TOOL_STEPS || 12),
  mcpServerPath: process.env.MCP_SERVER_PATH || fileURLToPath(new URL('../mcp/server.ts', import.meta.url)),
  skillsDir: process.env.SKILLS_DIR || fileURLToPath(new URL('./skills', import.meta.url)),
  agentsDir: process.env.AGENTS_DIR || fileURLToPath(new URL('./agents', import.meta.url)),
}
