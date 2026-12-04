export default defineEventHandler((event) => {
  const id = getRouterParam(event, 'id') ?? ''
  const builtin = BUILTIN_AGENTS.find(b => b.id === id)
  if (builtin) {
    throw createError({ statusCode: 400, statusMessage: 'Built-in agents are defined in code and have no editable specification' })
  }
  const raw = readAgentRaw(id)
  if (raw === null) {
    throw createError({ statusCode: 404, statusMessage: `No agent definition with id "${id}"` })
  }
  const agents = listAgents()
  const entry = agents.find(a => a.id === id) ?? null
  return { entry, raw }
})
