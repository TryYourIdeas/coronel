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
