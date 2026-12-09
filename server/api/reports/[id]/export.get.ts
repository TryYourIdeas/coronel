import { exportFilename, reportMarkdown } from '../../../../shared/reports'

export default defineEventHandler(async (event) => {
  const reportId = getRouterParam(event, 'id') ?? ''
  const report = await getItem('reports', reportId)
  if (!report) {
    throw createError({ statusCode: 404, statusMessage: 'Report not found' })
  }

  const query = getQuery(event)
  const versionValue = query.version === undefined ? '' : String(query.version)
  let source = report
  let version: number | undefined
  if (versionValue) {
    const versions = await listItems('reportVersions', { reportId })
    const found = versions.find(candidate => candidate.id === versionValue)
      ?? versions.find(candidate => String(candidate.version) === versionValue)
    if (!found) {
      throw createError({ statusCode: 400, statusMessage: 'Version not found for this report' })
    }
    source = found
    version = found.version
  }

  const project = await getItem('projects', report.projectId)
  const markdown = reportMarkdown({
    title: source.title,
    content: source.content ?? '',
    references: source.references ?? [],
  })
  const filename = exportFilename(project?.name ?? 'project', source.title, version)

  setHeader(event, 'content-type', 'text/markdown; charset=utf-8')
  setHeader(event, 'content-disposition', `attachment; filename="${filename}"`)
  return markdown
})