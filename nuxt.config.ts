// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  css: ['~/assets/css/main.css'],
  // Pinned because the MCP client config hard-codes this port, and Nuxt would
  // otherwise drift to whatever is free. Ports must be in 5000-5500 (CLAUDE.md).
  devServer: { port: 5000 },
  app: {
    head: {
      title: 'Coronel Planner',
    },
  },
})
