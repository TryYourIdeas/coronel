export default defineEventHandler((event) => {
  const filter: Record<string, string> = {}
  for (const [key, value] of Object.entries(getQuery(event))) {
    if (typeof value === 'string' && value) filter[key] = value
  }
  return listItems('reports', filter)
})