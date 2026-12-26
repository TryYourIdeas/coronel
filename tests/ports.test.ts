import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

describe('planner app port', () => {
  it.each([
    ['nuxt.config.ts', 'devServer: { port: 5000 }'],
    ['Dockerfile', 'PORT=5000'],
    ['Dockerfile', 'EXPOSE 5000'],
    ['docker-compose.yml', '"5000:5000"'],
    ['docker-compose.yml', 'PLANNER_BASE_URL: http://planner:5000'],
    ['mcp/server.ts', "'http://localhost:5000'"],
    ['agent/config.ts', "'http://localhost:5000'"],
  ])('%s declares %s', (file, expected) => {
    expect(read(file)).toContain(expected)
  })
})
