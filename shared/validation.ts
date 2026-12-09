// Shared by the store and the editors so the client-side check and the API
// rejection cannot drift apart.
export const DESCRIPTION_MAX_LENGTH = 5000

// Returns a user-facing message, or null when the value may be saved.
export function validateDescription(value: unknown): string | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') return 'Description must be text'
  if (value.length > DESCRIPTION_MAX_LENGTH) {
    return `Description must be ${DESCRIPTION_MAX_LENGTH} characters or fewer (currently ${value.length})`
  }
  return null
}

// Empty clears the optional repository URL; otherwise it must be an http(s) URL.
export function validateRepositoryUrl(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null
  if (typeof value !== 'string') return 'Repository URL must be text'
  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return 'Repository URL must start with http:// or https://'
    }
    return null
  }
  catch {
    return 'Repository URL must be a valid URL'
  }
}
