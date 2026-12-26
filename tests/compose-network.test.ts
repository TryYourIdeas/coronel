import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const compose = readFileSync(new URL('../docker-compose.yml', import.meta.url), 'utf8')

describe('compose network', () => {
  it('enables IPv6 on the default network, for a database that only answers on IPv6', () => {
    expect(compose).toMatch(/^networks:\n {2}default:\n {4}enable_ipv6: true$/m)
  })
})

describe('planner image', () => {
  // With IPv6 on the network, Docker forwards [::1] to the container over IPv6.
  it('listens on IPv4 and IPv6', () => {
    const dockerfile = readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8')
    expect(dockerfile).toMatch(/\bNITRO_HOST=::(\s|$)/)
  })
})

describe('database', () => {
  it('is external: Compose has no bundled postgres service or volume', () => {
    expect(compose).not.toMatch(/^ *postgres(-data)?:/m)
  })
})
