import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
    // PGlite (WASM Postgres) is more reliable in a forked process than in a
    // worker thread, and migrations take a moment on first run.
    pool: 'forks',
    testTimeout: 20000,
    hookTimeout: 20000,
  },
})