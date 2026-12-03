import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js'
import { config } from './config.ts'

let clientPromise: Promise<Client> | null = null

function connectMcp(): Promise<Client> {
  const transport = new StdioClientTransport({
    command: 'node',
    args: [config.mcpServerPath],
    env: { ...getDefaultEnvironment(), PLANNER_BASE_URL: config.plannerBaseUrl },
  })
  const client = new Client({ name: 'planner-agent', version: '1.0.0' })
  return client.connect(transport).then(() => client)
}

export function getMcp(): Promise<Client> {
  clientPromise ??= connectMcp().catch((err) => {
    clientPromise = null
    throw err
  })
  return clientPromise
}

export async function listMcpTools() {
  const { tools } = await (await getMcp()).listTools()
  return tools
}

export async function callMcpTool(name: string, args: Record<string, unknown>): Promise<string> {
  const result = await (await getMcp()).callTool({ name, arguments: args })
  const content = (result.content as { type: string, text?: string }[] | undefined) ?? []
  const text = content
    .map(c => (c.type === 'text' ? c.text ?? '' : JSON.stringify(c)))
    .join('\n')
  return text || JSON.stringify(result)
}
