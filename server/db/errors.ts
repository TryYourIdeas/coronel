function errorCode(err: any): string | undefined {
  return err?.code ?? err?.cause?.code
}

function constraintName(err: any): string | undefined {
  return err?.constraint ?? err?.cause?.constraint
}

export function mapDbError(err: any): never {
  if (err?.statusCode) throw err

  const code = errorCode(err)
  const constraint = constraintName(err)

  if (code === '23505') {
    if (constraint === 'uq_sprints_active') {
      throw createError({
        statusCode: 409,
        statusMessage: 'Another sprint is already active; deactivate it first',
      })
    }
    if (constraint === 'uq_report_versions_version') {
      throw createError({ statusCode: 409, statusMessage: 'Report version conflict; retry' })
    }
    throw createError({ statusCode: 409, statusMessage: 'Duplicate record' })
  }
  if (code === '23503') {
    throw createError({ statusCode: 400, statusMessage: 'Referenced record not found' })
  }
  if (code === '23514') {
    throw createError({ statusCode: 400, statusMessage: 'Invalid field value' })
  }
  if (code === '23502') {
    throw createError({ statusCode: 400, statusMessage: 'A required field is missing' })
  }
  if (code === '22P02') {
    throw createError({ statusCode: 400, statusMessage: 'Invalid value' })
  }
  if (code === '42P01') {
    throw createError({
      statusCode: 503,
      statusMessage: 'Database schema is not migrated; run `npm run db:migrate`',
    })
  }
  throw err
}