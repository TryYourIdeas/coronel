/** One line for each error in the `cause` chain, so wrapped driver errors stay visible. */
export function describeError(error: unknown): string {
  const lines: string[] = []
  const seen = new Set<unknown>()
  for (let current: any = error; current && !seen.has(current); current = current.cause) {
    seen.add(current)
    let line = current.message || current.name || String(current)
    if (current.code) line += ` (${current.code})`
    if (Array.isArray(current.errors)) line += `: ${current.errors.map((e: any) => e.message).join('; ')}`
    lines.push(line.trim())
  }
  return lines.join('\nCaused by: ')
}
