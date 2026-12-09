import { diffLines, diffReferences } from '../../../../shared/reports'

export default defineEventHandler(async (event) => {
  const reportId = getRouterParam(event, 'id') ?? ''
  const report = await getItem('reports', reportId)
  if (!report) {
    throw createError({ statusCode: 404, statusMessage: 'Report not found' })
  }

  const query = getQuery(event)
  const fromValue = String(query.from ?? '')
  const toValue = String(query.to ?? '')
  if (!fromValue || !toValue) {
    throw createError({ statusCode: 400, statusMessage: 'from and to versions are required' })
  }

  const versions = await listItems('reportVersions', { reportId })
  const resolve = (value: string) =>
    versions.find(version => version.id === value)
    ?? versions.find(version => String(version.version) === value)

  const from = resolve(fromValue)
  const to = resolve(toValue)
  if (!from || !to) {
    throw createError({ statusCode: 400, statusMessage: 'Both versions must belong to this report' })
  }

  return {
    from: { id: from.id, version: from.version, createdAt: from.createdAt },
    to: { id: to.id, version: to.version, createdAt: to.createdAt },
    lines: diffLines(from.content ?? '', to.content ?? ''),
    references: diffReferences(from.references ?? [], to.references ?? []),
  }
})