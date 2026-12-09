process.env.TZ = 'UTC'

// Nitro auto-imports createError for server code; unit tests run outside
// Nitro, so provide an equivalent global. Keep the shape store.ts relies on:
// an Error carrying statusCode/statusMessage.
;(globalThis as any).createError = (opts: { statusCode?: number, statusMessage?: string, message?: string, data?: unknown }) =>
  Object.assign(new Error(opts.statusMessage || opts.message || 'Error'), {
    statusCode: opts.statusCode,
    statusMessage: opts.statusMessage,
    data: opts.data,
  })
